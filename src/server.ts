import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { authenticateIdentity, consumeLoginAttempt } from "./engines/identity/authentication.js";
import { registerHumanIdentity } from "./engines/identity/registration.js";
import { findActiveSession, revokeSession } from "./engines/identity/session-repository.js";
import { checkDatabase, closeDatabase, getDatabasePool, startSpatialEventListener } from "./system/database.js";
import { listIdentityAuthenticators, revokeIdentityAuthenticator } from "./engines/identity/authenticator-repository.js";
import { createRegistrationOptions, verifyRegistration, createPasswordlessAuthenticationOptions, verifyPasswordlessAuthentication } from "./engines/identity/webauthn-service.js";
import { issueIdentityRecoveryCodes, recoverIdentityWithCode } from "./engines/identity/recovery-repository.js";
import { registerIdentityDevice, listIdentityDevices, revokeIdentityDevice } from "./engines/identity/device-repository.js";
import { createStepUpOptions, verifyStepUp } from "./engines/identity/step-up.js";
import { createAvatar, listAvatarsForIdentity, setDefaultAvatar, transitionAvatar } from "./engines/avatar/repository.js";
import { updateAvatarProfile, listAvatarRevisions, approveFaceReconstruction } from "./engines/avatar/application.js";
import { createWorld, getWorld, listDiscoverableWorlds, transitionWorld, createWorldInstance, listWorldInstances, enterWorld, leaveWorld, getWorldPresence } from "./engines/world/repository.js";
import { validateCreateWorld } from "./engines/world/types.js";
import { validateSpatialUpdate } from "./engines/spatial/types.js";
import { resolveSpatialResumeCursor } from "./engines/spatial/event-cursor.js";
import { isKnownSpatialAckCursor, validateSpatialClientAck } from "./engines/spatial/client-ack.js";
import { incrementSpatialMetric, observeSpatialDuration, observeSpatialEventAge, spatialMetricsSnapshot } from "./engines/spatial/observability.js";
import { planSpatialReconciliation } from "./engines/spatial/reconciliation.js";
import { wakeSpatialWorldDispatchers } from "./engines/spatial/event-notification.js";
import { updateSpatialPresence, getNearbyPresence, claimSpatialControl, advanceBodyRecovery } from "./engines/spatial/repository.js";
import { createSafetyZone, listSafetyZones } from "./engines/spatial/safety-zones.js";
import { getMobilitySafetyStatus } from "./engines/spatial/mobility-repository.js";
import { validateMobilitySensorObservation } from "./engines/spatial/mobility-sensor.js";
import { getAuthorizedSpatialNavigationRoute, getAuthorizedSpatialNavigationProgress, validateSpatialNavigationExecution } from "./engines/spatial/navigation-service.js";
import { recordMobilitySensorObservation } from "./engines/spatial/mobility-sensor-repository.js";
import { validateCreateAvatar } from "./engines/avatar/types.js";
import { createFaceCaptureSet, type FaceCaptureUpload } from "./engines/avatar/face-capture-intake.js";
import { SupabasePrivateFaceObjectStorage } from "./engines/avatar/private-face-storage.js";
import { FACE_RECONSTRUCTION_CONSENT_VERSION, FACE_PRESENTATION_STYLES, type FaceCaptureView, type FaceCaptureExpression } from "./engines/avatar/face-reconstruction-types.js";
import { livenessPayload } from "./system/health.js";
import { validateSocialMessage, validateSocialGroup, validateSocialPrivacy } from "./engines/social/types.js";
import { getSocialProfile, updateSocialProfile, listSocialRelationships, requestSocialRelationship, respondSocialRelationship, createSocialGroup, listSocialGroups, joinSocialGroup, leaveSocialGroup, createDirectConversation, sendSocialMessage, listSocialMessages, listSocialConversations } from "./engines/social/repository.js";

const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 3000);
const MAX_BODY_BYTES = 64 * 1024;

type WorldStream = { worldId: string; identityId: string; response: ServerResponse; heartbeat: ReturnType<typeof setInterval> | null; cursor: string; ready: boolean; pending: string[] };
type WorldDispatcher = { timer: ReturnType<typeof setInterval>; busy: boolean };
const worldStreams = new Set<WorldStream>();
const worldStreamsByWorld = new Map<string, Set<WorldStream>>();
const worldDispatchers = new Map<string, WorldDispatcher>();
const MAX_PENDING_WORLD_EVENTS = 256;
const MAX_WORLD_STREAM_BUFFER_BYTES = 1024 * 1024;
const MAX_WORLD_STREAMS_PER_WORLD = 512;
function emitWorldEvent(stream:WorldStream,event:string,payload:unknown):void {
 if(stream.response.destroyed||stream.response.writableEnded)return;
 const frame=`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
 if(!stream.ready){
  if(stream.pending.length>=MAX_PENDING_WORLD_EVENTS){incrementSpatialMetric("stream_overflows");stream.response.destroy();return;}
  stream.pending.push(frame);
  return;
 }
 if(stream.response.writableLength>MAX_WORLD_STREAM_BUFFER_BYTES){incrementSpatialMetric("stream_overflows");stream.response.destroy();return;}
 try{stream.response.write(frame);}catch{stream.response.destroy();}
}
function flushWorldEvents(stream:WorldStream):void {
 if(stream.response.destroyed)return;
 stream.ready=true;
 const queued=stream.pending.splice(0);
 for(const frame of queued){
  if(stream.response.destroyed||stream.response.writableLength>MAX_WORLD_STREAM_BUFFER_BYTES){stream.response.destroy();return;}
  try{stream.response.write(frame);}catch{stream.response.destroy();return;}
 }
}
async function pollWorldDispatcher(worldId:string, notificationReceivedAt?:number):Promise<void>{
 const dispatcher=worldDispatchers.get(worldId);
 if(!dispatcher||dispatcher.busy)return;
 if(notificationReceivedAt!==undefined)observeSpatialDuration("notification_to_poll",Math.max(0,Date.now()-notificationReceivedAt));
 const registered=worldStreamsByWorld.get(worldId);
 if(registered){
  for(const stream of registered){
   if(stream.response.destroyed||stream.response.writableEnded){registered.delete(stream);worldStreams.delete(stream);}
  }
  if(!registered.size)worldStreamsByWorld.delete(worldId);
 }
 const streams=[...(worldStreamsByWorld.get(worldId)??[])].filter(stream=>!stream.response.destroyed&&!stream.response.writableEnded&&stream.ready);
 if(!streams.length){clearInterval(dispatcher.timer);worldDispatchers.delete(worldId);return;}
 dispatcher.busy=true;
 const pollStartedAt=Date.now();
 incrementSpatialMetric("dispatcher_polls");
 try{
  const high=await getDatabasePool().query<{cursor:string}>("SELECT COALESCE(MAX(id),0)::text AS cursor FROM rb_spatial_events WHERE world_id=$1",[worldId]);
  const highWater=String(high.rows[0]?.cursor??"0");
  if(!/^\d+$/.test(highWater))throw new Error("spatial_event_cursor_invalid");
  const behind=streams.filter(stream=>BigInt(stream.cursor)<BigInt(highWater));
  if(!behind.length)return;
  const minimumCursor=behind.reduce((minimum,stream)=>BigInt(stream.cursor)<minimum?BigInt(stream.cursor):minimum,BigInt(behind[0]!.cursor)).toString();
  const identities=[...new Set(behind.map(stream=>stream.identityId))];
  const changed=await getDatabasePool().query<{identity_id:string;cursor:string;latest_event_at:string}>("SELECT own.identity_id,MAX(e.id)::text AS cursor,(array_agg(e.recorded_at ORDER BY e.id DESC))[1]::text AS latest_event_at FROM rb_spatial_events e JOIN rb_world_memberships subject ON subject.id=e.membership_id AND subject.membership_state='active' JOIN rb_world_memberships own ON own.world_id=subject.world_id AND own.instance_id=subject.instance_id AND own.identity_id=ANY($4::uuid[]) AND own.membership_state='active' WHERE e.world_id=$1 AND e.id>$2 AND e.id<=$3 GROUP BY own.identity_id",[worldId,minimumCursor,highWater,identities]);
  const changedByIdentity=new Map<string,string>();
  const eventTimestampByIdentity=new Map<string,string>();
  for(const row of changed.rows){changedByIdentity.set(row.identity_id,row.cursor);eventTimestampByIdentity.set(row.identity_id,row.latest_event_at);}
  const targets=planSpatialReconciliation(behind.map(stream=>({identityId:stream.identityId,cursor:stream.cursor})),highWater,changedByIdentity);
  const snapshots=new Map<string,Promise<unknown>>();
  for(let index=0;index<behind.length;index++){
   const stream=behind[index]!;
   const target=targets[index];
   stream.cursor=highWater;
   if(stream.response.destroyed||stream.response.writableEnded)continue;
   if(stream.response.writableLength>MAX_WORLD_STREAM_BUFFER_BYTES){stream.response.destroy();continue;}
   if(target?.reconcile){
    incrementSpatialMetric("dispatcher_reconciliations");
    let snapshot=snapshots.get(stream.identityId);
    if(!snapshot){snapshot=getWorldPresence(worldId,stream.identityId);snapshots.set(stream.identityId,snapshot);}
    try{
     const snapshotStartedAt=Date.now();
     const presence=await snapshot;
     observeSpatialDuration("dispatcher_snapshot",Date.now()-snapshotStartedAt);
     incrementSpatialMetric("dispatcher_snapshots");
     if(stream.response.destroyed||stream.response.writableEnded)continue;
     if(stream.response.writableLength>MAX_WORLD_STREAM_BUFFER_BYTES){stream.response.destroy();continue;}
     stream.response.write("id: "+highWater+"\nevent: presence\ndata: "+JSON.stringify({presence,snapshot:true,replay:true,cursor:highWater})+"\n\n");
     const eventRecordedAt=eventTimestampByIdentity.get(stream.identityId);
     if(eventRecordedAt)observeSpatialEventAge(eventRecordedAt);
    }catch{if(!stream.response.destroyed&&!stream.response.writableEnded)stream.response.destroy();}
   }else{
    incrementSpatialMetric("dispatcher_cursor_only");
    stream.response.write("id: "+highWater+"\nevent: cursor\ndata: "+JSON.stringify({cursor:highWater})+"\n\n");
   }
  }
 }catch{
  incrementSpatialMetric("dispatcher_poll_errors");
  for(const stream of streams)if(!stream.response.destroyed&&!stream.response.writableEnded)stream.response.destroy();
 }finally{observeSpatialDuration("dispatcher_poll",Date.now()-pollStartedAt);dispatcher.busy=false;}
}
function ensureWorldDispatcher(worldId:string):void{
 if(worldDispatchers.has(worldId))return;
 const dispatcher:WorldDispatcher={timer:setInterval(()=>{void pollWorldDispatcher(worldId);},500),busy:false};
 worldDispatchers.set(worldId,dispatcher);
}
function registerWorldStream(stream:WorldStream):void{
 incrementSpatialMetric("streams_opened");
 worldStreams.add(stream);
 let streams=worldStreamsByWorld.get(stream.worldId);
 if(!streams){streams=new Set<WorldStream>();worldStreamsByWorld.set(stream.worldId,streams);}
 streams.add(stream);
}
function removeWorldStream(stream:WorldStream):void{
 if(worldStreams.delete(stream))incrementSpatialMetric("streams_closed");
 const streams=worldStreamsByWorld.get(stream.worldId);
 streams?.delete(stream);
 if(streams&&!streams.size)worldStreamsByWorld.delete(stream.worldId);
 stopWorldDispatcherIfIdle(stream.worldId);
}
function stopWorldDispatcherIfIdle(worldId:string):void{
 if((worldStreamsByWorld.get(worldId)?.size??0)>0)return;
 const dispatcher=worldDispatchers.get(worldId);
 if(dispatcher){clearInterval(dispatcher.timer);worldDispatchers.delete(worldId);}
}
function sharedWorldPresenceReads(worldId:string,streams:WorldStream[]):Map<string,ReturnType<typeof getWorldPresence>>{
 const reads=new Map<string,ReturnType<typeof getWorldPresence>>();
 for(const stream of streams)if(!reads.has(stream.identityId))reads.set(stream.identityId,getWorldPresence(worldId,stream.identityId));
 return reads;
}
async function broadcastBodyState(event:{worldId:string;identityId:string;avatarId:string|null;bodyState:"standing"|"recovering";balance:number;impulse:{x:number;y:number};stateDurationMs:number;pose:import("./engines/spatial/dynamics.js").ArticulatedBodyPose}):Promise<void>{
 if(!event.avatarId)return;
 const streams=[...(worldStreamsByWorld.get(event.worldId)??[])].filter(stream=>!stream.response.destroyed);
 const payload={avatarId:event.avatarId,bodyState:event.bodyState,balance:event.balance,impulse:event.impulse,stateDurationMs:event.stateDurationMs,pose:event.pose,occurredAt:new Date().toISOString()};
 const reads=sharedWorldPresenceReads(event.worldId,streams);
 await Promise.all(streams.map(async stream=>{
  try{const presence=await reads.get(stream.identityId)!;if(!presence.some((p:any)=>p.avatar_id===event.avatarId))return;
   emitWorldEvent(stream,"body-state",payload);
  }catch{}
 }));
}
async function broadcastWorldPresence(worldId: string): Promise<void> {
  const streams = [...(worldStreamsByWorld.get(worldId)??[])].filter((stream) => !stream.response.destroyed);
  const reads=sharedWorldPresenceReads(worldId,streams);
  await Promise.all(streams.map(async (stream) => {
    try {
      const presence = await reads.get(stream.identityId)!;
      emitWorldEvent(stream,"presence",{presence});
    } catch {
      emitWorldEvent(stream,"unavailable",{});
    }
  }));
}

type WorldBodyContact = { otherMembershipId: string; kind: "shoulder_brush" | "body_collision"; normal: { x: number; y: number }; penetration: number; displacedPosition?: {x:number;y:number;z:number}; displacedMovementSequence?: number; balance?: number; bodyState?: "standing"|"staggering"|"fallen"|"recovering"; stateDurationMs?: number; impulse?: {x:number;y:number}; counterpartBodyState?: "standing"|"staggering"|"fallen"|"recovering"; counterpartBalance?: number; counterpartStateDurationMs?: number; counterpartImpulse?: {x:number;y:number}; pose?: import("./engines/spatial/dynamics.js").ArticulatedBodyPose; counterpartPose?: import("./engines/spatial/dynamics.js").ArticulatedBodyPose };
async function broadcastWorldContacts(worldId: string, actorIdentityId: string, contacts: WorldBodyContact[]): Promise<void> {
  if (!contacts.length) return;
  const ids = [...new Set(contacts.map(contact => contact.otherMembershipId))];
  const result = await getDatabasePool().query<{ membership_id: string; identity_id: string; actor_avatar_id: string; other_avatar_id: string }>(
    `SELECT DISTINCT actor.avatar_id AS actor_avatar_id,other.id AS membership_id,other.identity_id,other.avatar_id AS other_avatar_id
     FROM rb_world_memberships actor
     JOIN rb_world_memberships other
       ON other.world_id=actor.world_id AND other.instance_id=actor.instance_id
      AND other.membership_state='active'
     WHERE actor.world_id=$1 AND actor.identity_id=$2
       AND actor.membership_state='active' AND other.id=ANY($3::uuid[])`,
    [worldId, actorIdentityId, ids],
  );
  const recipients = new Set([actorIdentityId, ...result.rows.map(row => row.identity_id)]);
  const streams = [...(worldStreamsByWorld.get(worldId)??[])].filter(stream => recipients.has(stream.identityId) && !stream.response.destroyed);
  await Promise.all(streams.map(async stream => {
    const isActor = stream.identityId===actorIdentityId;
    const visibleContacts = contacts.filter(contact => isActor || result.rows.some(row => row.identity_id===stream.identityId && row.membership_id===contact.otherMembershipId));
    for (const contact of visibleContacts) {
      const counterpart = result.rows.find(row => row.membership_id===contact.otherMembershipId);
      if (!counterpart) continue;
      const payload = { otherAvatarId: isActor ? counterpart.other_avatar_id : counterpart.actor_avatar_id,
        kind: contact.kind, normal: isActor ? contact.normal : {x:-contact.normal.x,y:-contact.normal.y},
        impact: Math.max(0,Math.min(1,contact.penetration/0.38)),
        ...(contact.bodyState ? {
          bodyState:isActor?contact.bodyState:(contact.counterpartBodyState??contact.bodyState),
          balance:isActor?contact.balance:(contact.counterpartBalance??contact.balance),
          stateDurationMs:isActor?contact.stateDurationMs:(contact.counterpartStateDurationMs??contact.stateDurationMs),
          impulse:isActor?contact.impulse:(contact.counterpartImpulse??{x:-(contact.impulse?.x||0),y:-(contact.impulse?.y||0)}),
          pose:isActor?contact.pose:(contact.counterpartPose??contact.pose),
          otherBodyState:isActor?(contact.counterpartBodyState??"standing"):contact.bodyState,
          otherBalance:isActor?(contact.counterpartBalance??1):(contact.balance??1),
          otherStateDurationMs:isActor?(contact.counterpartStateDurationMs??0):(contact.stateDurationMs??0),
          otherImpulse:isActor?(contact.counterpartImpulse??{x:0,y:0}):(contact.impulse??{x:0,y:0}),
          otherPose:isActor?contact.counterpartPose:contact.pose,
        } : {}),
        ...(!isActor && contact.displacedPosition && Number.isSafeInteger(contact.displacedMovementSequence)
          ? {selfDisplaced:true,position:contact.displacedPosition,movementSequence:contact.displacedMovementSequence} : {}),
        occurredAt: new Date().toISOString() };
      emitWorldEvent(stream,"contact",payload);
    }
  }));
}



const MAX_FACE_CAPTURE_BODY_BYTES = 52 * 1024 * 1024;
type MultipartPart = { name: string; filename?: string; contentType?: string; data: Buffer };
async function readMultipart(req: IncomingMessage): Promise<Map<string, MultipartPart>> {
  const contentType = req.headers["content-type"] ?? "";
  const match = contentType.match(/^multipart\/form-data;\s*boundary=(?:"([^"]+)"|([^;]+))/i);
  const boundary = match?.[1] ?? match?.[2]?.trim();
  if (!boundary || boundary.length > 200) throw new Error("multipart_boundary_invalid");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += b.length;
    if (size > MAX_FACE_CAPTURE_BODY_BYTES) throw new Error("face_capture_request_too_large");
    chunks.push(b);
  }
  const body = Buffer.concat(chunks), delimiter = Buffer.from(`--${boundary}`);
  const parts = new Map<string, MultipartPart>();
  let cursor = 0;
  while (true) {
    const start = body.indexOf(delimiter, cursor);
    if (start < 0) break;
    let hs = start + delimiter.length;
    if (body.subarray(hs, hs + 2).toString() === "--") break;
    if (body.subarray(hs, hs + 2).toString() === "\r\n") hs += 2;
    const he = body.indexOf(Buffer.from("\r\n\r\n"), hs);
    if (he < 0) throw new Error("multipart_headers_invalid");
    const headers = body.subarray(hs, he).toString("latin1");
    const next = body.indexOf(delimiter, he + 4);
    if (next < 0) throw new Error("multipart_terminator_missing");
    let end = next;
    if (body.subarray(end - 2, end).toString() === "\r\n") end -= 2;
    const d = headers.match(/content-disposition:\s*form-data;[^\r\n]*name="([^"]+)"(?:;\s*filename="([^"]*)")?/i);
    if (!d) throw new Error("multipart_disposition_invalid");
    const ct = headers.match(/content-type:\s*([^\r\n]+)/i);
    if (parts.has(d[1])) throw new Error("multipart_duplicate_field");
    parts.set(d[1], { name:d[1], ...(d[2] !== undefined ? {filename:d[2]} : {}),
      ...(ct ? {contentType:ct[1].trim().toLowerCase()} : {}), data:body.subarray(he+4,end) });
    cursor = next;
  }
  return parts;
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new Error("request_body_too_large");
    chunks.push(buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("invalid_json");
  }
}

async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method === "GET" && (req.url === "/" || req.url === "/app")) {
    try {
      const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
      res.end(html);
    } catch {
      json(res, 503, { error: "web_client_unavailable" });
    }
    return;
  }
  if (req.method === "GET" && req.url === "/world-3d.js") {
    try {
      const script = await readFile(new URL("../public/world-3d.js", import.meta.url), "utf8");
      res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" });
      res.end(script);
    } catch {
      json(res, 503, { error: "world_renderer_unavailable" });
    }
    return;
  }
  if (req.method === "GET" && req.url === "/internal/metrics/spatial") {\n    const configured = process.env.SPATIAL_METRICS_TOKEN ?? "";\n    const authorization = req.headers.authorization;\n    const supplied = typeof authorization === "string" && authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";\n    const expectedBytes = Buffer.from(configured);\n    const suppliedBytes = Buffer.from(supplied);\n    if (!configured || expectedBytes.length !== suppliedBytes.length || !timingSafeEqual(expectedBytes, suppliedBytes))\n      return json(res, configured ? 401 : 404, { error: configured ? "unauthenticated" : "not_found" });\n    res.setHeader("cache-control", "no-store");\n    return json(res, 200, spatialMetricsSnapshot({ activeWorlds: worldDispatchers.size, activeStreams: worldStreams.size }));\n  }\n  if (req.method === "GET" && req.url === "/health/live") {
    return json(res, 200, livenessPayload());
  }
  if (req.method === "GET" && req.url === "/health/ready") {
    const postgres = await checkDatabase();
    const ready = postgres.status === "ok";
    return json(res, ready ? 200 : 503, {
      status: ready ? "ready" : "not_ready",
      service: "reality-bridge-api",
      dependencies: { postgres },
    });
  }
  if (req.method === "POST" && req.url === "/v1/identity/register") {
    let body: unknown;
    try { body = await readJson(req); }
    catch (error) {
      const code = error instanceof Error ? error.message : "invalid_json";
      return json(res, code === "request_body_too_large" ? 413 : 400, { error: code });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json(res,400,{error:"invalid_request"});
    const input = body as Record<string,unknown>;
    const rateKey = typeof input.email === "string" ? input.email : typeof input.handle === "string" ? input.handle : "registration";
    if (!await consumeLoginAttempt("register:"+rateKey.toLowerCase(),req.socket.remoteAddress??"unknown"))
      return json(res,429,{error:"rate_limited"});
    try {
      const result = await registerHumanIdentity({
        handle: typeof input.handle === "string" ? input.handle : "",
        displayName: typeof input.displayName === "string" ? input.displayName : "",
        email: typeof input.email === "string" ? input.email : null,
        password: typeof input.password === "string" ? input.password : "",
        deviceLabel: typeof input.deviceLabel === "string" ? input.deviceLabel : "REALITY BRIDGE Web",
      });
      if (!result.ok) return json(res,result.reason==="invalid_input"?400:409,{error:result.reason});
      return json(res,201,{identity:result.identity,session:result.session});
    } catch { return json(res,500,{error:"registration_failed"}); }
  }
  if (req.method === "POST" && req.url === "/v1/identity/authenticate") {
    let body: unknown;
    try {
      body = await readJson(req);
    } catch (error) {
      const code = error instanceof Error ? error.message : "invalid_json";
      return json(res, code === "request_body_too_large" ? 413 : 400, { error: code });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json(res, 400, { error: "invalid_request" });
    }
    const input = body as Record<string, unknown>;
    if (typeof input.identifier !== "string" || typeof input.password !== "string" ||
        (input.deviceLabel !== undefined && input.deviceLabel !== null && typeof input.deviceLabel !== "string")) {
      return json(res, 400, { error: "invalid_request" });
    }
    const requestIdHeader = req.headers["x-request-id"];
    const requestId = typeof requestIdHeader === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(requestIdHeader)
      ? requestIdHeader : null;
    const result = await authenticateIdentity({
      identifier: input.identifier,
      password: input.password,
      deviceLabel: typeof input.deviceLabel === "string" ? input.deviceLabel : null,
      requestId,
      clientAddress: req.socket.remoteAddress ?? "unknown",
    });
    if (!result.authenticated) {
      return json(res, 401, { error: "invalid_credentials" });
    }
    return json(res, 200, {
      identity: {
        id: result.identityId,
        handle: result.handle,
        displayName: result.displayName,
      },
      session: result.session,
    });
  }
  if (req.url?.startsWith("/v1/identity/authenticators/") ||
      req.url === "/v1/identity/authenticators") {
    const passkeyRateAllowed = await consumeLoginAttempt(`passkey:${req.method}:${req.url}`, req.socket.remoteAddress ?? "unknown");
    if (!passkeyRateAllowed) return json(res, 429, { error: "rate_limited" });
    const authorization = req.headers.authorization;
    const token = typeof authorization === "string" && authorization.startsWith("Bearer ")
      ? authorization.slice(7).trim() : "";
    const session = await findActiveSession(token);
    const authenticated = Boolean(session);

    if (req.method === "POST" && req.url === "/v1/identity/authenticators/authentication/options") {
      try { return json(res, 200, await createPasswordlessAuthenticationOptions()); }
      catch { return json(res, 503, { error: "passkey_unavailable" }); }
    }
    if (req.method === "POST" && req.url === "/v1/identity/authenticators/authentication/verify") {
      let body: unknown;
      try { body = await readJson(req); } catch { return json(res, 400, { error: "invalid_request" }); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return json(res, 400, { error: "invalid_request" });
      const input = body as Record<string, unknown>;
      if (typeof input.challengeId !== "string" || !input.response || typeof input.response !== "object") {
        return json(res, 400, { error: "invalid_request" });
      }
      try { return json(res, 200, await verifyPasswordlessAuthentication(input.challengeId, input.response)); }
      catch { return json(res, 401, { error: "passkey_authentication_failed" }); }
    }
    if (!authenticated || !session) return json(res, 401, { error: "unauthenticated" });

    if (req.method === "POST" && req.url === "/v1/identity/authenticators/registration/options") {
      let body: unknown;
      try { body = await readJson(req); } catch { return json(res, 400, { error: "invalid_request" }); }
      const deviceLabel = body && typeof body === "object" && !Array.isArray(body)
        ? (body as Record<string, unknown>).deviceLabel : null;
      if (deviceLabel !== null && deviceLabel !== undefined && typeof deviceLabel !== "string") {
        return json(res, 400, { error: "invalid_request" });
      }
      try { return json(res, 200, await createRegistrationOptions(session.identityId, deviceLabel as string | null)); }
      catch { return json(res, 400, { error: "passkey_registration_unavailable" }); }
    }
    if (req.method === "POST" && req.url === "/v1/identity/authenticators/registration/verify") {
      let body: unknown;
      try { body = await readJson(req); } catch { return json(res, 400, { error: "invalid_request" }); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return json(res, 400, { error: "invalid_request" });
      const input = body as Record<string, unknown>;
      if (typeof input.challengeId !== "string" || !input.response || typeof input.response !== "object" ||
          (input.deviceLabel !== undefined && input.deviceLabel !== null && typeof input.deviceLabel !== "string")) {
        return json(res, 400, { error: "invalid_request" });
      }
      try {
        const authenticator = await verifyRegistration(session.identityId, input.challengeId,
          input.response, typeof input.deviceLabel === "string" ? input.deviceLabel : null);
        return json(res, 201, { authenticator });
      } catch { return json(res, 400, { error: "passkey_registration_failed" }); }
    }
    if (req.method === "GET" && req.url === "/v1/identity/authenticators") {
      return json(res, 200, { authenticators: await listIdentityAuthenticators(session.identityId) });
    }
    const revokeMatch = req.method === "DELETE"
      ? req.url.match(/^\/v1\/identity\/authenticators\/([0-9a-f-]{36})$/i) : null;
    if (revokeMatch) {
      const revoked = await revokeIdentityAuthenticator(session.identityId, revokeMatch[1]);
      return json(res, revoked ? 200 : 404, revoked ? { revoked: true } : { error: "authenticator_not_found" });
    }
  }
  const worldPath=new URL(req.url??"/","http://localhost").pathname;
  if(worldPath==="/v1/worlds"||/^\/v1\/worlds\/[0-9a-f-]{36}(?:\/(publish|maintenance|instances|enter|leave|presence|events|control|move|nearby|safety-zones|safety-status|mobility-signal|telemetry-ping|ack|navigation\/route|navigation\/progress))?$/i.test(worldPath)){
    const auth=req.headers.authorization;
    const token=typeof auth==="string"&&auth.startsWith("Bearer ")?auth.slice(7).trim():"";
    const session=await findActiveSession(token);
    if(!session)return json(res,401,{error:"unauthenticated"});
    if(req.method==="GET"&&worldPath==="/v1/worlds")return json(res,200,{worlds:await listDiscoverableWorlds(session.identityId)});
    if(req.method==="POST"&&worldPath==="/v1/worlds"){
      let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
      const valid=validateCreateWorld(body);if(!valid.valid)return json(res,400,{error:"world_validation_failed",details:valid.errors});
      try{return json(res,201,{world:await createWorld(valid.value,session.identityId)});}catch{return json(res,409,{error:"world_creation_conflict"});}
    }
    const match=worldPath.match(/^\/v1\/worlds\/([0-9a-f-]{36})(?:\/(publish|maintenance|instances|enter|leave|presence|events|control|move|emote|nearby|safety-zones|safety-status|mobility-signal|telemetry-ping|ack|navigation\/route|navigation\/validate|navigation\/progress))?$/i);
    if(match){
      const id=match[1],action=match[2];
      if(req.method==="GET"&&!action){const world=await getWorld(id,session.identityId);return world?json(res,200,{world}):json(res,404,{error:"world_not_found"});}
      if(req.method==="POST"&&action==="navigation/validate"){
        let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
        if(!body||typeof body!=="object"||Array.isArray(body))return json(res,400,{error:"invalid_request"});
        const input=body as Record<string,unknown>;
        if(typeof input.instanceId!=="string"||!/^[0-9a-f-]{36}$/i.test(input.instanceId)||typeof input.expectedGeometryRevision!=="string"||!/^[a-f0-9]{64}$/.test(input.expectedGeometryRevision))return json(res,400,{error:"spatial_navigation_request_invalid"});
        try{
          const result=await validateSpatialNavigationExecution({worldId:id,instanceId:input.instanceId,identityId:session.identityId,expectedGeometryRevision:input.expectedGeometryRevision});
          if(!result.valid)return json(res,409,{valid:false,error:result.reason,...(result.geometryRevision?{geometryRevision:result.geometryRevision}:{})});
          return json(res,200,{valid:true,geometryRevision:result.geometryRevision,readOnly:true});
        }catch(error){
          const code=error instanceof Error?error.message:"spatial_navigation_unavailable";
          if(code==="spatial_navigation_instance_not_found")return json(res,404,{error:"world_instance_not_found"});
          if(code==="spatial_navigation_request_invalid")return json(res,400,{error:"spatial_navigation_request_invalid"});
          return json(res,503,{error:"spatial_navigation_unavailable"});
        }
      }
      if(req.method==="POST"&&action==="navigation/progress"){
        let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
        if(!body||typeof body!=="object"||Array.isArray(body))return json(res,400,{error:"invalid_request"});
        const input=body as Record<string,unknown>;
        const position=input.position&&typeof input.position==="object"&&!Array.isArray(input.position)?input.position as Record<string,unknown>:null;
        if(typeof input.instanceId!=="string"||!/^[0-9a-f-]{36}$/i.test(input.instanceId)
          ||!input.origin||typeof input.origin!=="object"||Array.isArray(input.origin)
          ||!input.destination||typeof input.destination!=="object"||Array.isArray(input.destination)
          ||!position||typeof position.x!=="number"||typeof position.y!=="number"
          ||!Number.isFinite(position.x)||!Number.isFinite(position.y)
          ||!Number.isInteger(input.nextWaypointIndex)||typeof input.expectedGeometryRevision!=="string"||!/^[a-f0-9]{64}$/.test(input.expectedGeometryRevision))
          return json(res,400,{error:"spatial_navigation_request_invalid"});
        try{
          const result=await getAuthorizedSpatialNavigationProgress({
            worldId:id,instanceId:input.instanceId,identityId:session.identityId,
            request:{origin:input.origin as {position:{x:number;y:number};z:number},destination:input.destination as {position:{x:number;y:number};z:number}},
            position:{x:position.x as number,y:position.y as number},
            nextWaypointIndex:input.nextWaypointIndex as number,
            expectedGeometryRevision:input.expectedGeometryRevision,
          });
          if(!result.authorized){
            if(result.reason==="spatial_navigation_geometry_changed")return json(res,409,{error:result.reason,geometryRevision:result.geometryRevision});
            return json(res,409,{error:result.reason});
          }
          return json(res,200,{route:result.route,progress:result.progress,geometryRevision:result.geometryRevision,advisory:true});
        }catch(error){
          const code=error instanceof Error?error.message:"spatial_navigation_unavailable";
          if(code==="spatial_navigation_instance_not_found")return json(res,404,{error:"world_instance_not_found"});
          if(code==="spatial_navigation_request_invalid"||code.startsWith("spatial_navigation_progress_"))return json(res,400,{error:code});
          return json(res,503,{error:"spatial_navigation_unavailable"});
        }
      }
      if(req.method==="POST"&&action==="navigation/route"){
        let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
        if(!body||typeof body!=="object"||Array.isArray(body))return json(res,400,{error:"invalid_request"});
        const input=body as Record<string,unknown>;
        if(typeof input.instanceId!=="string"||!/^[0-9a-f-]{36}$/i.test(input.instanceId)
          ||!input.origin||typeof input.origin!=="object"||Array.isArray(input.origin)
          ||!input.destination||typeof input.destination!=="object"||Array.isArray(input.destination)
          ||(input.expectedGeometryRevision!==undefined&&(typeof input.expectedGeometryRevision!=="string"||!/^[a-f0-9]{64}$/.test(input.expectedGeometryRevision))))
          return json(res,400,{error:"spatial_navigation_request_invalid"});
        try{
          const result=await getAuthorizedSpatialNavigationRoute({
            worldId:id,instanceId:input.instanceId,identityId:session.identityId,
            request:{origin:input.origin as {position:{x:number;y:number};z:number},destination:input.destination as {position:{x:number;y:number};z:number}},
            expectedGeometryRevision:input.expectedGeometryRevision as string|undefined,
          });
          if(!result.authorized){
            if(result.reason==="spatial_navigation_geometry_changed")return json(res,409,{error:result.reason,geometryRevision:result.geometryRevision});
            return json(res,409,{error:result.reason});
          }
          return json(res,200,{route:result.route,geometryRevision:result.geometryRevision,readOnly:true});
        }catch(error){
          const code=error instanceof Error?error.message:"spatial_navigation_unavailable";
          if(code==="spatial_navigation_instance_not_found")return json(res,404,{error:"world_instance_not_found"});
          if(code==="spatial_navigation_request_invalid")return json(res,400,{error:"spatial_navigation_request_invalid"});
          return json(res,503,{error:"spatial_navigation_unavailable"});
        }
      }
      if(req.method==="GET"&&action==="presence")return json(res,200,{presence:await getWorldPresence(id,session.identityId)});
      if(req.method==="POST"&&action==="telemetry-ping"){
        let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
        const nonce=body&&typeof body==="object"&&!Array.isArray(body)?(body as Record<string,unknown>).nonce:null;
        if(typeof nonce!=="string"||nonce.length<1||nonce.length>96)return json(res,400,{error:"telemetry_nonce_invalid"});
        try{await getWorldPresence(id,session.identityId);return json(res,200,{nonce,serverTime:Date.now()});}
        catch{return json(res,409,{error:"active_world_membership_required"});}
      }
      if(req.method==="POST"&&action==="ack"){
        let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
        const high=await getDatabasePool().query<{cursor:string}>("SELECT COALESCE(MAX(id),0)::text AS cursor FROM rb_spatial_events WHERE world_id=$1",[id]);
        const highWater=String(high.rows[0]?.cursor??"0");
        const acknowledgement=validateSpatialClientAck(body,highWater);
        if(!acknowledgement){incrementSpatialMetric("client_ack_rejected");return json(res,400,{error:"spatial_client_ack_invalid"});}
        const membership=await getDatabasePool().query("SELECT 1 FROM rb_world_memberships WHERE world_id=$1 AND identity_id=$2 AND membership_state='active' LIMIT 1",[id,session.identityId]);
        if(!membership.rowCount){incrementSpatialMetric("client_ack_rejected");return json(res,409,{error:"active_world_membership_required"});}
        const event=acknowledgement.cursor==="0"?{rows:[] as {recorded_at:string|null}[]}:await getDatabasePool().query<{cursor:string;recorded_at:string|null}>("SELECT id::text AS cursor,recorded_at::text AS recorded_at FROM rb_spatial_events WHERE world_id=$1 AND id=$2",[id,acknowledgement.cursor]);
        if(!isKnownSpatialAckCursor(acknowledgement.cursor,event.rows[0]?.cursor??null)){incrementSpatialMetric("client_ack_rejected");return json(res,400,{error:"spatial_client_ack_cursor_unknown"});}
        await getDatabasePool().query(
          `INSERT INTO rb_spatial_client_acknowledgements (world_id,identity_id,session_id,cursor,applied_movement_sequence)
           VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (world_id,identity_id,session_id) DO UPDATE
           SET cursor=GREATEST(rb_spatial_client_acknowledgements.cursor,EXCLUDED.cursor),
               applied_movement_sequence=CASE WHEN EXCLUDED.cursor>=rb_spatial_client_acknowledgements.cursor THEN EXCLUDED.applied_movement_sequence ELSE rb_spatial_client_acknowledgements.applied_movement_sequence END,
               acknowledged_at=clock_timestamp()`,
          [id,session.identityId,session.sessionId,acknowledgement.cursor,acknowledgement.appliedMovementSequence],
        );
        incrementSpatialMetric("client_acknowledgements");
        if(event.rows[0]?.recorded_at)observeSpatialEventAge(event.rows[0].recorded_at,Date.now(),"event_to_client_ack");
        return json(res,202,{acknowledged:true,cursor:acknowledgement.cursor,appliedMovementSequence:acknowledgement.appliedMovementSequence});
      }
      if(req.method==="GET"&&action==="events"){
        const existing=[...worldStreams].filter(stream=>stream.identityId===session.identityId);
        if(existing.length>=2)return json(res,429,{error:"world_stream_limit"});
        const worldStreamCount=worldStreamsByWorld.get(id)?.size??0;
        if(worldStreamCount>=MAX_WORLD_STREAMS_PER_WORLD)return json(res,429,{error:"world_stream_capacity"});
        const high=await getDatabasePool().query<{cursor:string}>("SELECT COALESCE(MAX(id),0)::text AS cursor FROM rb_spatial_events WHERE world_id=$1",[id]);
        const highWater=String(high.rows[0]?.cursor??"0");
        const savedAck=await getDatabasePool().query<{cursor:string}>(
          "SELECT cursor::text AS cursor FROM rb_spatial_client_acknowledgements WHERE world_id=$1 AND identity_id=$2 AND session_id=$3",
          [id,session.identityId,session.sessionId],
        );
        const cursor=resolveSpatialResumeCursor(req.headers["last-event-id"],savedAck.rows[0]?.cursor,highWater);
        const stream:WorldStream={worldId:id,identityId:session.identityId,response:res,heartbeat:null,cursor,ready:false,pending:[]};
        registerWorldStream(stream);
        res.on("close",()=>{if(stream.heartbeat)clearInterval(stream.heartbeat);removeWorldStream(stream);});
        let initial;
        try{initial=await getWorldPresence(id,session.identityId);}catch{
          removeWorldStream(stream);
          if(!res.headersSent)return json(res,404,{error:"world_not_available"});
          res.end();return;
        }
        res.writeHead(200,{"content-type":"text/event-stream; charset=utf-8","cache-control":"no-cache, no-transform","connection":"keep-alive","x-accel-buffering":"no"});
        res.write("retry: 3000\n");
        if(res.destroyed){removeWorldStream(stream);return;}
        res.write("id: "+cursor+"\nevent: presence\ndata: "+JSON.stringify({presence:initial,snapshot:true,cursor})+"\n\n");
        flushWorldEvents(stream);
        stream.heartbeat=setInterval(()=>{if(!res.destroyed&&!res.writableEnded){try{res.write(": keep-alive\n\n");}catch{res.destroy();}}},20000);
        ensureWorldDispatcher(id);
        return;
      }
      if(req.method==="POST"&&action==="mobility-signal"){
        let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
        const valid=validateMobilitySensorObservation(body);
        if(!valid.valid)return json(res,400,{error:"mobility_signal_invalid",details:valid.errors});
        try{return json(res,202,{observation:await recordMobilitySensorObservation({worldId:id,identityId:session.identityId,sessionId:session.sessionId,observation:valid.value})});}
        catch(error){const code=error instanceof Error?error.message:"mobility_signal_rejected";return json(res,code==="active_physical_membership_required"?409:400,{error:code});}
      }
      if(req.method==="GET"&&action==="safety-status"){
        try{return json(res,200,{safety:await getMobilitySafetyStatus(id,session.identityId)});}
        catch(error){const code=error instanceof Error?error.message:"mobility_safety_unavailable";return json(res,code==="active_world_membership_required"?404:400,{error:code});}
      }
      if(req.method==="GET"&&action==="safety-zones"){
        try{return json(res,200,{zones:await listSafetyZones(id,session.identityId)});}
        catch{return json(res,404,{error:"world_not_available"});}
      }
      if(req.method==="POST"&&action==="safety-zones"){
        let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
        if(!body||typeof body!=="object"||Array.isArray(body))return json(res,400,{error:"invalid_request"});
        const input=body as Record<string,unknown>;
        if(typeof input.zoneKey!=="string"||(input.safetyLevel!=="restricted"&&input.safetyLevel!=="caution"))return json(res,400,{error:"safety_zone_invalid"});
        try{return json(res,201,{zone:await createSafetyZone({worldId:id,actorIdentityId:session.identityId,zoneKey:input.zoneKey,safetyLevel:input.safetyLevel,geometry:input.geometry,source:"operator"})});}
        catch(error){const code=error instanceof Error?error.message:"safety_zone_creation_failed";return json(res,code==="world_owner_required"?403:400,{error:code});}
      }
      if(req.method==="GET"&&action==="nearby"){
        const url=new URL(req.url??"/","http://localhost");
        const radius=Number(url.searchParams.get("radius")??"50");
        if(!Number.isFinite(radius)||radius<1||radius>500)return json(res,400,{error:"radius_invalid"});
        try{return json(res,200,{presence:await getNearbyPresence(id,session.identityId,radius)});}
        catch{return json(res,404,{error:"world_not_available"});}
      }
      if(req.method==="POST"&&action==="control"){
        let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
        if(!body||typeof body!=="object"||Array.isArray(body))return json(res,400,{error:"invalid_request"});
        const mode=(body as Record<string,unknown>).mode;
        if(mode!=="remote"&&mode!=="physical"&&mode!=="spectator")return json(res,400,{error:"presence_mode_invalid"});
        try{return json(res,200,{control:await claimSpatialControl(id,session.identityId,session.sessionId,mode)});}
        catch(error){return json(res,409,{error:error instanceof Error?error.message:"spatial_control_rejected"});}
      }
      if(req.method==="POST"&&action==="move"){
        let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
        const valid=validateSpatialUpdate(body);
        if(!valid.valid)return json(res,400,{error:"spatial_update_invalid",details:valid.errors});
        try{const presence=await updateSpatialPresence(id,session.identityId,session.sessionId,valid.value);void broadcastWorldPresence(id);void broadcastWorldContacts(id,session.identityId,(presence.contacts||[]) as WorldBodyContact[]);return json(res,200,{presence});}
        catch(error){const code=error instanceof Error?error.message:"spatial_update_rejected";
          return json(res,code==="body_recovery_in_progress"?423:code==="spatial_version_conflict"?409:code==="physical_safety_block"?403:409,{error:code});}
      }
      if(req.method==="POST"&&action==="publish"||req.method==="POST"&&action==="maintenance"){
        let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
        const expectedVersion=body&&typeof body==="object"?(body as Record<string,unknown>).expectedVersion:undefined;
        if(!Number.isSafeInteger(expectedVersion))return json(res,400,{error:"expected_version_required"});
        const next=action==="publish"?"published":"maintenance";
        const world=await transitionWorld(id,session.identityId,next,expectedVersion as number);
        return world?json(res,200,{world}):json(res,409,{error:"world_transition_conflict"});
      }
      if(req.method==="GET"&&action==="instances"){
        try{return json(res,200,{instances:await listWorldInstances(id,session.identityId)});}
        catch{return json(res,404,{error:"world_not_available"});}
      }
      if(req.method==="POST"&&action==="instances"){
        let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
        if(!body||typeof body!=="object"||Array.isArray(body))return json(res,400,{error:"invalid_request"});
        const x=body as Record<string,unknown>;
        if(typeof x.instanceKey!=="string"||!/^[a-zA-Z0-9_-]{3,64}$/.test(x.instanceKey))return json(res,400,{error:"instance_key_invalid"});
        try{return json(res,201,{instance:await createWorldInstance(id,session.identityId,x.instanceKey,typeof x.capacity==="number"?x.capacity:100,typeof x.regionId==="string"?x.regionId:null)});}catch{return json(res,409,{error:"instance_creation_failed"});}
      }
      if(req.method==="POST"&&action==="enter"){
        let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
        if(!body||typeof body!=="object"||Array.isArray(body))return json(res,400,{error:"invalid_request"});
        const x=body as Record<string,unknown>;
        if(typeof x.instanceId!=="string"||typeof x.avatarId!=="string")return json(res,400,{error:"invalid_request"});
        try{const membership=await enterWorld(id,session.identityId,x.instanceId,x.avatarId);void broadcastWorldPresence(id);return json(res,201,{membership});}catch{return json(res,409,{error:"world_entry_rejected"});}
      }
      if(req.method==="POST"&&action==="leave"){
        const left=await leaveWorld(id,session.identityId);if(left)void broadcastWorldPresence(id);return json(res,left?200:404,left?{left:true}:{error:"not_in_world"});
      }
    }
  }
  const socialPath=new URL(req.url??"/","http://localhost").pathname;
  if (socialPath === "/v1/social/profile" || socialPath === "/v1/social/relationships" ||
      socialPath === "/v1/social/groups" || socialPath === "/v1/social/conversations" ||
      /^\/v1\/social\/(relationships|groups|conversations)\/[0-9a-f-]{36}(?:\/(accept|reject|block|unblock|join|leave|messages))?$/i.test(socialPath)) {
    const authorization=req.headers.authorization;
    const token=typeof authorization==="string"&&authorization.startsWith("Bearer ")?authorization.slice(7).trim():"";
    const session=await findActiveSession(token);
    if(!session)return json(res,401,{error:"unauthenticated"});
    const identityId=session.identityId;
    if(req.method==="GET"&&req.url==="/v1/social/profile")return json(res,200,{profile:await getSocialProfile(identityId)});
    if(req.method==="PATCH"&&req.url==="/v1/social/profile"){
      let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
      const v=validateSocialPrivacy(body);if(!v.valid)return json(res,400,{error:"social_privacy_invalid",details:v.errors});
      return json(res,200,{profile:await updateSocialProfile(identityId,v.value)});
    }
    if(req.method==="GET"&&req.url==="/v1/social/relationships")return json(res,200,{relationships:await listSocialRelationships(identityId)});
    if(req.method==="POST"&&req.url==="/v1/social/relationships"){
      let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
      const target=body&&typeof body==="object"&&!Array.isArray(body)?(body as Record<string,unknown>).identityId:null;
      if(typeof target!=="string")return json(res,400,{error:"identity_id_required"});
      try{return json(res,201,{relationship:await requestSocialRelationship(identityId,target)});}
      catch(error){const code=error instanceof Error?error.message:"relationship_request_failed";return json(res,code==="target_identity_not_found"?404:409,{error:code});}
    }
    if(req.method==="POST"&&/^\/v1\/social\/relationships\/[0-9a-f-]{36}\/(accept|reject|block|unblock)$/i.test(req.url??"")){
      const m=(req.url??"").match(/^\/v1\/social\/relationships\/([0-9a-f-]{36})\/(accept|reject|block|unblock)$/i)!;
      try{return json(res,200,{relationship:await respondSocialRelationship(identityId,m[1],m[2] as "accept"|"reject"|"block"|"unblock")});}
      catch(error){const code=error instanceof Error?error.message:"relationship_action_failed";return json(res,code==="relationship_not_found"?404:403,{error:code});}
    }
    if(req.method==="GET"&&req.url==="/v1/social/groups")return json(res,200,{groups:await listSocialGroups(identityId)});
    if(req.method==="POST"&&req.url==="/v1/social/groups"){
      let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
      const v=validateSocialGroup(body);if(!v.valid)return json(res,400,{error:"social_group_invalid",details:v.errors});
      return json(res,201,{group:await createSocialGroup(identityId,v.value)});
    }
    const groupMatch=(req.url??"").match(/^\/v1\/social\/groups\/([0-9a-f-]{36})\/(join|leave)$/i);
    if(req.method==="POST"&&groupMatch){
      try{if(groupMatch[2]==="join")return json(res,200,{joined:await joinSocialGroup(identityId,groupMatch[1])});
        return json(res,200,{left:await leaveSocialGroup(identityId,groupMatch[1])});}
      catch(error){const code=error instanceof Error?error.message:"group_action_failed";return json(res,code==="group_not_found"?404:409,{error:code});}
    }
    if(req.method==="GET"&&req.url==="/v1/social/conversations")return json(res,200,{conversations:await listSocialConversations(identityId)});
    if(req.method==="POST"&&req.url==="/v1/social/conversations"){
      let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
      const target=body&&typeof body==="object"&&!Array.isArray(body)?(body as Record<string,unknown>).identityId:null;
      if(typeof target!=="string")return json(res,400,{error:"identity_id_required"});
      try{return json(res,201,{conversation:await createDirectConversation(identityId,target)});}
      catch(error){const code=error instanceof Error?error.message:"conversation_creation_failed";return json(res,code==="direct_messages_not_allowed"||code==="relationship_blocked"?403:409,{error:code});}
    }
    const messageMatch=socialPath.match(/^\/v1\/social\/conversations\/([0-9a-f-]{36})\/messages$/i);
    if(messageMatch&&req.method==="GET"){
      const url=new URL(req.url??"/","http://localhost"),before=url.searchParams.get("before")??undefined;
      if(before!==undefined&&!/^\d{1,20}$/.test(before))return json(res,400,{error:"message_cursor_invalid"});
      return json(res,200,{messages:await listSocialMessages(identityId,messageMatch[1],before)});
    }
    if(messageMatch&&req.method==="POST"){
      let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
      const v=validateSocialMessage(body);if(!v.valid)return json(res,400,{error:"social_message_invalid",details:v.errors});
      try{return json(res,201,{message:await sendSocialMessage(identityId,messageMatch[1],v.value.body)});}
      catch(error){const code=error instanceof Error?error.message:"message_send_failed";return json(res,code==="conversation_membership_required"?403:409,{error:code});}
    }
    return json(res,405,{error:"method_not_allowed"});
  }

  const faceAssetsMatch = req.method === "GET"
    ? (req.url ?? "").match(/^\/v1\/avatars\/([0-9a-f-]{36})\/face-reconstructions\/([0-9a-f-]{36})\/assets$/i) : null;
  if (faceAssetsMatch) {
    const authorization=req.headers.authorization;
    const token=typeof authorization==="string"&&authorization.startsWith("Bearer ")?authorization.slice(7).trim():"";
    const session=await findActiveSession(token);
    if(!session)return json(res,401,{error:"unauthenticated"});
    const result=await getDatabasePool().query(
      `SELECT r.status,r.result_asset_manifest
       FROM rb_avatar_face_reconstructions r
       JOIN rb_avatars a ON a.id=r.avatar_id
       WHERE r.id=$1 AND r.avatar_id=$2 AND r.identity_id=$3
         AND a.identity_id=$3 AND r.status IN ('review_required','completed')`,
      [faceAssetsMatch[2],faceAssetsMatch[1],session.identityId]);
    const assets=result.rows[0]?.result_asset_manifest;
    if(!assets||typeof assets!=="object")return json(res,404,{error:"face_assets_not_found"});
    const entries=Object.entries(assets as Record<string,unknown>);
    const requiredAssetNames=["headMesh","baseColor","normal","roughness","preview"];
    if(entries.length!==5||requiredAssetNames.some(name=>!Object.prototype.hasOwnProperty.call(assets,name)))
      return json(res,409,{error:"face_asset_manifest_incomplete"});
    try {
      const storage=new SupabasePrivateFaceObjectStorage();
      const signedAssets=await Promise.all(entries.map(async ([name,value])=>{
        if(!value||typeof value!=="object"||typeof (value as Record<string,unknown>).storageKey!=="string"||
          typeof (value as Record<string,unknown>).contentType!=="string")
          throw new Error("face_asset_manifest_invalid");
        const descriptor=value as Record<string,string>;
        return [name,{url:await storage.createSignedReadUrl(descriptor.storageKey,300),
          contentType:descriptor.contentType,expiresInSeconds:300}] as const;
      }));
      return json(res,200,{assets:Object.fromEntries(signedAssets),private:true,expiresInSeconds:300});
    } catch { return json(res,503,{error:"face_assets_unavailable"}); }
  }

  const facePreviewMatch = req.method === "GET"
    ? (req.url ?? "").match(/^\/v1\/avatars\/([0-9a-f-]{36})\/face-reconstructions\/([0-9a-f-]{36})\/preview$/i) : null;
  if (facePreviewMatch) {
    const authorization=req.headers.authorization;
    const token=typeof authorization==="string"&&authorization.startsWith("Bearer ")?authorization.slice(7).trim():"";
    const session=await findActiveSession(token);
    if(!session)return json(res,401,{error:"unauthenticated"});
    const result=await getDatabasePool().query(
      `SELECT r.result_asset_manifest FROM rb_avatar_face_reconstructions r
       WHERE r.id=$1 AND r.avatar_id=$2 AND r.identity_id=$3 AND r.status='review_required'`,
      [facePreviewMatch[2],facePreviewMatch[1],session.identityId]);
    const assets=result.rows[0]?.result_asset_manifest;
    const preview=assets&&typeof assets==="object"?(assets as Record<string,unknown>).preview:null;
    if(!preview||typeof preview!=="object"||typeof (preview as Record<string,unknown>).storageKey!=="string")
      return json(res,404,{error:"face_preview_not_found"});
    try {
      const signedUrl=await new SupabasePrivateFaceObjectStorage().createSignedReadUrl(
        (preview as Record<string,string>).storageKey,300);
      return json(res,200,{preview:{url:signedUrl,expiresInSeconds:300,private:true}});
    } catch { return json(res,503,{error:"face_preview_unavailable"}); }
  }

  const faceApprovalMatch = req.method === "POST"
    ? (req.url ?? "").match(/^\/v1\/avatars\/([0-9a-f-]{36})\/face-reconstructions\/([0-9a-f-]{36})\/approve$/i) : null;
  if (faceApprovalMatch) {
    const authorization=req.headers.authorization;
    const token=typeof authorization==="string"&&authorization.startsWith("Bearer ")?authorization.slice(7).trim():"";
    const session=await findActiveSession(token);
    if(!session)return json(res,401,{error:"unauthenticated"});
    let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
    if(!body||typeof body!=="object"||Array.isArray(body)||!Number.isSafeInteger((body as Record<string,unknown>).expectedVersion))
      return json(res,400,{error:"expected_version_required"});
    try {
      const avatar=await approveFaceReconstruction({avatarId:faceApprovalMatch[1],
        reconstructionId:faceApprovalMatch[2],identityId:session.identityId,
        expectedVersion:(body as Record<string,number>).expectedVersion});
      return avatar?json(res,200,{avatar,approved:true}):json(res,404,{error:"avatar_not_found"});
    } catch(error) {
      const code=error instanceof Error?error.message:"face_reconstruction_approval_failed";
      const status=code==="avatar_version_conflict"||code==="face_reconstruction_approval_conflict"?409:
        code==="face_reconstruction_not_reviewable"||code==="face_reconstruction_result_incomplete"?409:400;
      return json(res,status,{error:code});
    }
  }

  const faceReconstructionStatusMatch = req.method === "GET"
    ? (req.url ?? "").match(/^\/v1\/avatars\/([0-9a-f-]{36})\/face-reconstructions\/([0-9a-f-]{36})$/i) : null;
  if (faceReconstructionStatusMatch) {
    const authorization = req.headers.authorization;
    const token = typeof authorization === "string" && authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    const session = await findActiveSession(token);
    if (!session) return json(res, 401, { error: "unauthenticated" });
    const result = await getDatabasePool().query(
      `SELECT r.id,r.status,r.presentation_style,r.face_detail_profile,r.failure_code,
         r.processing_attempts,r.created_at,r.updated_at,r.source_delete_after,r.source_deleted_at,
         (SELECT count(*)::int FROM rb_avatar_face_capture_assets a WHERE a.reconstruction_id=r.id) AS capture_count
       FROM rb_avatar_face_reconstructions r
       WHERE r.id=$1 AND r.avatar_id=$2 AND r.identity_id=$3`,
      [faceReconstructionStatusMatch[2], faceReconstructionStatusMatch[1], session.identityId],
    );
    const row = result.rows[0];
    if (!row) return json(res, 404, { error: "face_reconstruction_not_found" });
    return json(res, 200, { reconstruction: {
      id: row.id, status: row.status, presentationStyle: row.presentation_style,
      faceDetailProfile: row.face_detail_profile, failureCode: row.failure_code,
      processingAttempts: row.processing_attempts, captureCount: row.capture_count,
      createdAt: row.created_at, updatedAt: row.updated_at,
      sourceDeleteAfter: row.source_delete_after, sourceDeletedAt: row.source_deleted_at,
    }});
  }
  const faceCaptureMatch = req.method === "POST" ? (req.url ?? "").match(/^\/v1\/avatars\/([0-9a-f-]{36})\/face-captures$/i) : null;
  if (faceCaptureMatch) {
    const auth = req.headers.authorization;
    const token = typeof auth === "string" && auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    const session = await findActiveSession(token);
    if (!session) return json(res,401,{error:"unauthenticated"});
    if (!await consumeLoginAttempt(`face-capture:${session.identityId}`,req.socket.remoteAddress??"unknown"))
      return json(res,429,{error:"rate_limited"});
    let parts: Map<string,MultipartPart>;
    try { parts=await readMultipart(req); }
    catch(error) { const code=error instanceof Error?error.message:"invalid_multipart"; return json(res,code==="face_capture_request_too_large"?413:400,{error:code}); }
    const field=(name:string)=>parts.get(name)?.data.toString("utf8")??"";
    const style=field("presentationStyle");
    if(!FACE_PRESENTATION_STYLES.includes(style as typeof FACE_PRESENTATION_STYLES[number]) ||
       field("consentAccepted")!=="true" || field("consentVersion")!==FACE_RECONSTRUCTION_CONSENT_VERSION)
      return json(res,400,{error:"face_capture_consent_or_style_invalid"});
    const required=[
      {name:"capture_front_neutral",view:"front",expression:"neutral"},
      {name:"capture_front_smiling",view:"front",expression:"smiling"},
      {name:"capture_profile_left_neutral",view:"profile_left",expression:"neutral"},
      {name:"capture_profile_right_neutral",view:"profile_right",expression:"neutral"},
    ] as const;
    const optional=[
      {name:"capture_three_quarter_left_neutral",view:"three_quarter_left",expression:"neutral"},
      {name:"capture_three_quarter_right_neutral",view:"three_quarter_right",expression:"neutral"},
      {name:"capture_front_frowning",view:"front",expression:"frowning"},
    ] as const;
    const captures:FaceCaptureUpload[]=[];
    for(const shot of [...required,...optional]){
      const file=parts.get(shot.name);
      if(!file && required.some(x=>x.name===shot.name)) return json(res,400,{error:"required_face_capture_missing",field:shot.name});
      if(!file) continue;
      if(!file.filename||!file.contentType) return json(res,400,{error:"face_capture_file_metadata_invalid"});
      captures.push({view:shot.view,expression:shot.expression,declaredMimeType:file.contentType,bytes:file.data,capturedAt:new Date().toISOString()});
    }
    try {
      const result=await createFaceCaptureSet({identityId:session.identityId,avatarId:faceCaptureMatch[1],
        presentationStyle:style as typeof FACE_PRESENTATION_STYLES[number],consentAccepted:true,
        consentVersion:FACE_RECONSTRUCTION_CONSENT_VERSION,captures},new SupabasePrivateFaceObjectStorage());
      return json(res,202,{reconstruction:result});
    } catch(error) {
      const code=error instanceof Error?error.message:"face_capture_failed";
      const status=code==="face_capture_avatar_not_owned_or_inactive"?404:
        code==="face_reconstruction_already_active"?409:
        code==="private_face_storage_not_configured"?503:400;
      return json(res,status,{error:code});
    }
  }
  if (req.url === "/v1/avatars" || /^\/v1\/avatars\/[0-9a-f-]{36}(?:\/(?:revisions|default|activate))?$/i.test(req.url ?? "")) {
    const authorization=req.headers.authorization;
    const token=typeof authorization==="string"&&authorization.startsWith("Bearer ")?authorization.slice(7).trim():"";
    const session=await findActiveSession(token);
    if(!session) return json(res,401,{error:"unauthenticated"});
    if(req.method==="GET"&&req.url==="/v1/avatars"){
      return json(res,200,{avatars:await listAvatarsForIdentity(session.identityId)});
    }
    if(req.method==="POST"&&req.url==="/v1/avatars"){
      let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
      const validation=validateCreateAvatar({...((body&&typeof body==="object"&&!Array.isArray(body))?body as object:{}),identityId:session.identityId});
      if(!validation.valid)return json(res,400,{error:"avatar_validation_failed",details:validation.errors});
      try{return json(res,201,{avatar:await createAvatar(validation.value,session.identityId)});}
      catch{return json(res,409,{error:"avatar_creation_conflict"});}
    }
    const match=(req.url??"").match(/^\/v1\/avatars\/([0-9a-f-]{36})(\/(revisions|default|activate))?$/i);
    if(match&&req.method==="GET"&&match[2]==="revisions"){
      return json(res,200,{revisions:await listAvatarRevisions(match[1],session.identityId)});
    }
    if(match&&req.method==="PATCH"&&!match[2]){
      let body:unknown;try{body=await readJson(req);}catch{return json(res,400,{error:"invalid_request"});}
      if(!body||typeof body!=="object"||Array.isArray(body))return json(res,400,{error:"invalid_request"});
      const input=body as Record<string,unknown>;
      if(!Number.isSafeInteger(input.expectedVersion))return json(res,400,{error:"expected_version_required"});
      try{
        const avatar=await updateAvatarProfile({avatarId:match[1],identityId:session.identityId,actorIdentityId:session.identityId,
          expectedVersion:input.expectedVersion as number,
          ...(typeof input.displayName==="string"?{displayName:input.displayName}:{}),
          ...(input.visibility==="private"||input.visibility==="unlisted"||input.visibility==="public"?{visibility:input.visibility}:{}),
          ...(input.appearance&&typeof input.appearance==="object"&&!Array.isArray(input.appearance)?{appearance:input.appearance as Record<string,unknown>}:{}),
          ...(input.assetManifest&&typeof input.assetManifest==="object"&&!Array.isArray(input.assetManifest)?{assetManifest:input.assetManifest as Record<string,unknown>}:{}),
        });
        return avatar?json(res,200,{avatar}):json(res,404,{error:"avatar_not_found"});
      }catch(error){return json(res,error instanceof Error&&error.message==="avatar_version_conflict"?409:400,
        {error:error instanceof Error?error.message:"avatar_update_failed"});}
    }
    if(match&&req.method==="POST"&&match[2]==="default"){
      const avatar=await setDefaultAvatar(match[1],session.identityId,session.identityId);
      return avatar?json(res,200,{avatar}):json(res,404,{error:"avatar_not_found"});
    }
    if(match&&req.method==="POST"&&match[2]==="activate"){
      const avatar=await transitionAvatar(match[1],session.identityId,"active",session.identityId);
      return avatar?json(res,200,{avatar}):json(res,409,{error:"avatar_transition_rejected"});
    }
    if(match&&req.method==="DELETE"&&!match[2]){
      const avatar=await transitionAvatar(match[1],session.identityId,"archived",session.identityId);
      return avatar?json(res,200,{avatar}):json(res,404,{error:"avatar_not_found"});
    }
  }
  if (req.url === "/v1/identity/step-up/options" || req.url === "/v1/identity/step-up/verify") {
    const allowed = await consumeLoginAttempt(`step-up:${req.method}:${req.url}`, req.socket.remoteAddress ?? "unknown");
    if (!allowed) return json(res, 429, { error: "rate_limited" });
    const authorization = req.headers.authorization;
    const token = typeof authorization === "string" && authorization.startsWith("Bearer ")
      ? authorization.slice(7).trim() : "";
    const session = await findActiveSession(token);
    if (!session) return json(res, 401, { error: "unauthenticated" });
    let body: unknown;
    try { body = await readJson(req); } catch { return json(res, 400, { error: "invalid_request" }); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json(res, 400, { error: "invalid_request" });
    const input = body as Record<string, unknown>;
    if (typeof input.operationCode !== "string" || typeof input.resourceBinding !== "string") {
      return json(res, 400, { error: "invalid_request" });
    }
    if (req.method === "POST" && req.url === "/v1/identity/step-up/options") {
      try {
        return json(res, 200, await createStepUpOptions({ identityId: session.identityId,
          sessionId: session.sessionId, operationCode: input.operationCode, resourceBinding: input.resourceBinding }));
      } catch { return json(res, 400, { error: "step_up_unavailable" }); }
    }
    if (req.method === "POST" && req.url === "/v1/identity/step-up/verify") {
      if (typeof input.challengeId !== "string" || !input.response || typeof input.response !== "object") {
        return json(res, 400, { error: "invalid_request" });
      }
      try {
        return json(res, 200, await verifyStepUp({ identityId: session.identityId,
          sessionId: session.sessionId, challengeId: input.challengeId, operationCode: input.operationCode,
          resourceBinding: input.resourceBinding, response: input.response }));
      } catch { return json(res, 401, { error: "step_up_verification_failed" }); }
    }
    return json(res, 405, { error: "method_not_allowed" });
  }
  if (req.url === "/v1/identity/devices" || /^\/v1\/identity\/devices\/[0-9a-f-]{36}$/i.test(req.url ?? "")) {
    const allowed = await consumeLoginAttempt(`device:${req.method}:${req.url}`, req.socket.remoteAddress ?? "unknown");
    if (!allowed) return json(res, 429, { error: "rate_limited" });
    const authorization = req.headers.authorization;
    const token = typeof authorization === "string" && authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    const session = await findActiveSession(token);
    if (!session) return json(res, 401, { error: "unauthenticated" });
    if (req.method === "GET" && req.url === "/v1/identity/devices") {
      return json(res, 200, { devices: await listIdentityDevices(session.identityId, session.sessionId) });
    }
    if (req.method === "POST" && req.url === "/v1/identity/devices") {
      let body: unknown;
      try { body = await readJson(req); } catch { return json(res, 400, { error: "invalid_request" }); }
      try { return json(res, 201, { device: await registerIdentityDevice(session.identityId, session.sessionId, body) }); }
      catch { return json(res, 400, { error: "device_registration_failed" }); }
    }
    const match = req.method === "DELETE" ? (req.url ?? "").match(/^\/v1\/identity\/devices\/([0-9a-f-]{36})$/i) : null;
    if (match) {
      const revoked = await revokeIdentityDevice(session.identityId, match[1]);
      return json(res, revoked ? 200 : 404, revoked ? { revoked: true } : { error: "device_not_found" });
    }
    return json(res, 405, { error: "method_not_allowed" });
  }
  if (req.method === "POST" && req.url === "/v1/identity/recover") {
    const allowed = await consumeLoginAttempt("identity-recovery", req.socket.remoteAddress ?? "unknown");
    if (!allowed) return json(res, 429, { error: "rate_limited" });
    let body: unknown;
    try { body = await readJson(req); } catch { return json(res, 400, { error: "invalid_request" }); }
    if (!body || typeof body !== "object" || Array.isArray(body) || typeof (body as Record<string, unknown>).code !== "string") {
      return json(res, 400, { error: "invalid_request" });
    }
    try {
      const recovered = await recoverIdentityWithCode((body as Record<string, string>).code);
      if (!recovered) return json(res, 401, { error: "recovery_failed" });
      return json(res, 200, { identity: { id: recovered.identityId }, session: {
        id: recovered.sessionId, token: recovered.token, expiresAt: recovered.expiresAt,
      }, nextStep: "register_new_passkey" });
    } catch { return json(res, 503, { error: "recovery_unavailable" }); }
  }
  if (req.method === "POST" && req.url === "/v1/identity/recovery-codes") {
    const authorization = req.headers.authorization;
    const token = typeof authorization === "string" && authorization.startsWith("Bearer ")
      ? authorization.slice(7).trim() : "";
    const session = await findActiveSession(token);
    if (!session) return json(res, 401, { error: "unauthenticated" });
    try {
      const codes = await issueIdentityRecoveryCodes(session.identityId);
      return json(res, 201, { codes, count: codes.length, expiresInDays: 365,
        warning: "Store these codes offline. They are shown only once." });
    } catch { return json(res, 400, { error: "recovery_codes_unavailable" }); }
  }
  if ((req.method === "GET" || req.method === "DELETE") && req.url === "/v1/identity/session") {
    const authorization = req.headers.authorization;
    const token = typeof authorization === "string" && authorization.startsWith("Bearer ")
      ? authorization.slice(7).trim() : "";
    const session = await findActiveSession(token);
    if (!session) return json(res, 401, { error: "unauthenticated" });
    if (req.method === "DELETE") {
      await revokeSession(token);
      return json(res, 200, { revoked: true });
    }
    const identity = await getDatabasePool().query<{ handle: string; display_name: string; identity_type: string }>(
      `SELECT p.handle, p.display_name, i.identity_type
       FROM rb_identities i JOIN rb_identity_profiles p ON p.identity_id = i.id
       WHERE i.id = $1 AND i.status = 'active'`,
      [session.identityId],
    );
    const profile = identity.rows[0];
    if (!profile) return json(res, 401, { error: "unauthenticated" });
    return json(res, 200, {
      identity: { id: session.identityId, handle: profile.handle,
        displayName: profile.display_name, type: profile.identity_type },
      session: { id: session.sessionId, expiresAt: session.expiresAt },
    });
  }
  json(res, 404, { error: "not_found" });
}

const server = createServer((req, res) => {
  void route(req, res).catch(() => json(res, 500, { error: "internal_error" }));
});

let shuttingDown = false;
const stopSpatialEventListener = startSpatialEventListener(({worldId}) => { const receivedAt=Date.now(); void pollWorldDispatcher(worldId,receivedAt); }, () => { wakeSpatialWorldDispatchers(worldDispatchers.keys(), (worldId) => { void pollWorldDispatcher(worldId); }); });
let bodySimulationBusy=false;
const bodySimulationTimer=setInterval(()=>{
 if(bodySimulationBusy||shuttingDown)return;
 bodySimulationBusy=true;
 void advanceBodyRecovery(200).then(events=>{for(const event of events)void broadcastBodyState(event);}).catch(()=>{}).finally(()=>{bodySimulationBusy=false;});
},250);
bodySimulationTimer.unref();
server.listen(port, host, () => {
  process.stdout.write(`REALITY BRIDGE API listening on http://${host}:${port}\n`);
});

function shutdown(): void {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(bodySimulationTimer);
  stopSpatialEventListener();
  server.close(() => {
    void closeDatabase().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

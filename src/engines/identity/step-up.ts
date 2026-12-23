import { createHash, randomBytes } from "node:crypto";
import { generateAuthenticationOptions, verifyAuthenticationResponse } from "@simplewebauthn/server";
import { getDatabasePool } from "../../system/database.js";
import { validateWebAuthnRelyingParty } from "./authenticators.js";
import { recordVerifiedAuthenticatorUse } from "./authenticator-repository.js";
import { appendAuditEventInTransaction } from "../audit/repository.js";

const OPERATION = /^[a-z][a-z0-9_.:-]{2,95}$/;
const BINDING = /^[a-f0-9]{64}$/;
const hash = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

function config() {
  const rpId = process.env.RB_WEBAUTHN_RP_ID;
  const origin = process.env.RB_WEBAUTHN_ORIGIN;
  if (!rpId || !origin) throw new Error("webauthn_not_configured");
  const checked = validateWebAuthnRelyingParty(rpId, origin);
  if (!checked.valid) throw new Error("webauthn_configuration_invalid");
  return { rpId: checked.rpId, origin: checked.origin };
}

/** resourceBinding must be a canonical server-defined resource identifier, never client prose. */
export async function createStepUpOptions(input: {
  identityId: string; sessionId: string; operationCode: string; resourceBinding: string;
}) {
  if (!OPERATION.test(input.operationCode) || typeof input.resourceBinding !== "string" ||
      input.resourceBinding.length < 1 || input.resourceBinding.length > 512) throw new Error("step_up_binding_invalid");
  const cfg = config();
  const session = await getDatabasePool().query(
    `SELECT s.id FROM rb_identity_sessions s JOIN rb_identities i ON i.id=s.identity_id
     WHERE s.id=$1 AND s.identity_id=$2 AND s.revoked_at IS NULL AND s.expires_at>now()
       AND i.status='active' AND i.identity_type='human'`, [input.sessionId,input.identityId]);
  if (!session.rows[0]) throw new Error("active_human_session_required");
  const options = await generateAuthenticationOptions({ rpID: cfg.rpId, userVerification: "required" });
  const id = randomBytes(16).toString("hex");
  const expiresAt = new Date(Date.now()+3*60*1000);
  await getDatabasePool().query(
    `INSERT INTO rb_step_up_challenges
      (id,identity_id,session_id,operation_code,resource_binding_hash,challenge_hash,rp_id,expected_origin,expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id,input.identityId,input.sessionId,input.operationCode,hash(input.resourceBinding),
      hash(options.challenge),cfg.rpId,cfg.origin,expiresAt]);
  return { ...options, stepUpChallengeId:id, expiresAt:expiresAt.toISOString() };
}

export async function verifyStepUp(input: {
  identityId:string; sessionId:string; challengeId:string; operationCode:string;
  resourceBinding:string; response:unknown;
}) {
  if (!OPERATION.test(input.operationCode) || typeof input.resourceBinding!=="string" ||
      input.resourceBinding.length<1 || input.resourceBinding.length>512 ||
      !input.response || typeof input.response!=="object" || Array.isArray(input.response)) throw new Error("step_up_request_invalid");
  const body=input.response as {id?:unknown;response?:{clientDataJSON?:unknown}};
  if(typeof body.id!=="string" || typeof body.response?.clientDataJSON!=="string") throw new Error("step_up_response_invalid");
  let challenge:string;
  try { challenge=(JSON.parse(Buffer.from(body.response.clientDataJSON,"base64url").toString("utf8")) as {challenge:string}).challenge; }
  catch { throw new Error("step_up_response_invalid"); }
  if(typeof challenge!=="string") throw new Error("step_up_response_invalid");
  const client=await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const selected=await client.query<{
      resource_binding_hash:string;rp_id:string;expected_origin:string;
    }>(`UPDATE rb_step_up_challenges SET consumed_at=now()
       WHERE id=$1 AND identity_id=$2 AND session_id=$3 AND operation_code=$4
         AND resource_binding_hash=$5 AND challenge_hash=$6 AND consumed_at IS NULL AND expires_at>now()
       RETURNING resource_binding_hash,rp_id,expected_origin`,
      [input.challengeId,input.identityId,input.sessionId,input.operationCode,hash(input.resourceBinding),hash(challenge)]);
    const ctx=selected.rows[0];
    if(!ctx) throw new Error("step_up_challenge_invalid");
    const cfg=config();
    if(ctx.rp_id!==cfg.rpId || ctx.expected_origin!==cfg.origin) throw new Error("step_up_configuration_changed");
    const found=await client.query<{
      id:string;identity_id:string;credential_id:string;public_key:Buffer;sign_count:string;transports:string[];
    }>(`SELECT a.id,a.identity_id,a.credential_id,a.public_key,a.sign_count,a.transports
       FROM rb_authenticators a JOIN rb_identities i ON i.id=a.identity_id
       WHERE a.credential_id=$1 AND a.status='active' AND i.status='active' AND i.identity_type='human'`,[body.id]);
    const credential=found.rows[0];
    if(!credential) throw new Error("step_up_credential_invalid");
    const verification=await verifyAuthenticationResponse({
      response:input.response as never,expectedChallenge:challenge,expectedOrigin:ctx.expected_origin,
      expectedRPID:ctx.rp_id,requireUserVerification:true,
      credential:{id:credential.credential_id,publicKey:new Uint8Array(credential.public_key),
        counter:Number(credential.sign_count),transports:credential.transports as never},
    });
    if(!verification.verified) throw new Error("step_up_not_verified");
    await client.query("COMMIT");
    const updated=await recordVerifiedAuthenticatorUse({authenticatorId:credential.id,identityId:credential.identity_id,
      newSignCount:verification.authenticationInfo.newCounter,backedUp:verification.authenticationInfo.credentialBackedUp});
    if(!updated) throw new Error("step_up_authenticator_invalid");
    const raw=randomBytes(32).toString("base64url");
    const grantHash=hash(raw);
    const grantId=randomBytes(16).toString("hex");
    await getDatabasePool().query(
      `INSERT INTO rb_step_up_grants
       (id,grant_hash,identity_id,session_id,operation_code,resource_binding_hash,expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,now()+interval '2 minutes')`,
      [grantId,grantHash,input.identityId,input.sessionId,input.operationCode,ctx.resource_binding_hash]);
    await appendAuditEventInTransactionForGrant(input.identityId,grantId,input.operationCode);
    return { grant:raw, expiresInSeconds:120 };
  } catch(error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw error;
  } finally { client.release(); }
}

async function appendAuditEventInTransactionForGrant(identityId:string,grantId:string,operationCode:string) {
  const db=await getDatabasePool().connect();
  try { await db.query("BEGIN"); await appendAuditEventInTransaction(db,{
    subjectIdentityId:identityId,eventType:"identity.step_up.grant_issued",outcome:"success",
    source:"identity-engine",metadata:{grantId,operationCode,expiresInSeconds:120},
  }); await db.query("COMMIT"); }
  catch(error){try{await db.query("ROLLBACK");}catch{} throw error;} finally{db.release();}
}

/** Call this with the transaction client that also performs the protected operation. */
export async function consumeStepUpGrantInTransaction(client: {
  query<T=unknown>(sql:string,params?:unknown[]):Promise<{rows:T[];rowCount?:number|null}>;
}, input:{grant:string;identityId:string;sessionId:string;operationCode:string;resourceBinding:string}):Promise<boolean> {
  if(typeof input.grant!=="string" || !OPERATION.test(input.operationCode) ||
    typeof input.resourceBinding!=="string" || input.resourceBinding.length<1 || input.resourceBinding.length>512) return false;
  const result=await client.query(
    `UPDATE rb_step_up_grants SET consumed_at=now()
     WHERE grant_hash=$1 AND identity_id=$2 AND session_id=$3 AND operation_code=$4
       AND resource_binding_hash=$5 AND consumed_at IS NULL AND expires_at>now()
       AND EXISTS (SELECT 1 FROM rb_identity_sessions s WHERE s.id=$3 AND s.identity_id=$2
         AND s.revoked_at IS NULL AND s.expires_at>now())`,
    [hash(input.grant),input.identityId,input.sessionId,input.operationCode,hash(input.resourceBinding)]);
  return result.rowCount===1;
}

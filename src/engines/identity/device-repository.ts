import {getDatabasePool} from "../../system/database.js";
import {appendAuditEventInTransaction} from "../audit/repository.js";
import {validateRegisterDevice,type IdentityDevice} from "./devices.js";
export async function registerIdentityDevice(identityId:string,sessionId:string,input:unknown):Promise<IdentityDevice>{
 const parsed=validateRegisterDevice(input);if(!parsed.valid)throw new Error(parsed.errors.join(","));
 const client=await getDatabasePool().connect();
 try{
  await client.query("BEGIN");
  const session=await client.query<{id:string}>("SELECT id FROM rb_identity_sessions WHERE id=$1 AND identity_id=$2 AND revoked_at IS NULL AND expires_at>now() FOR UPDATE",[sessionId,identityId]);
  if(!session.rows[0])throw new Error("active_session_required");
  const result=await client.query<{id:string;first_seen_at:Date;last_seen_at:Date}>(
   "INSERT INTO rb_identity_devices(identity_id,device_label,platform,created_by_session_id) VALUES($1,$2,$3,$4) RETURNING id,first_seen_at,last_seen_at",
   [identityId,parsed.value.deviceLabel,parsed.value.platform,sessionId]);
  const row=result.rows[0];if(!row)throw new Error("device_registration_failed");
  await client.query("UPDATE rb_identity_sessions SET device_id=$2,device_label=$3 WHERE id=$1",[sessionId,row.id,parsed.value.deviceLabel]);
  await appendAuditEventInTransaction(client,{subjectIdentityId:identityId,eventType:"identity.device.registered",outcome:"success",source:"identity-engine",metadata:{deviceId:row.id,platform:parsed.value.platform}});
  await client.query("COMMIT");
  return {id:row.id,identityId,deviceLabel:parsed.value.deviceLabel,platform:parsed.value.platform,trustState:"unverified",firstSeenAt:row.first_seen_at.toISOString(),lastSeenAt:row.last_seen_at.toISOString(),revokedAt:null,activeSessionCount:1,currentSession:true};
 }catch(error){try{await client.query("ROLLBACK")}catch{}throw error}finally{client.release()}
}
export async function listIdentityDevices(identityId:string,currentSessionId:string):Promise<IdentityDevice[]>{
 const result=await getDatabasePool().query<{id:string;device_label:string;platform:IdentityDevice["platform"];trust_state:IdentityDevice["trustState"];first_seen_at:Date;last_seen_at:Date;revoked_at:Date|null;active_session_count:string;current_session:boolean}>(
  `SELECT d.id,d.device_label,d.platform,d.trust_state,d.first_seen_at,d.last_seen_at,d.revoked_at,
   count(s.id) FILTER(WHERE s.revoked_at IS NULL AND s.expires_at>now()) AS active_session_count,
   bool_or(s.id=$2) AS current_session
   FROM rb_identity_devices d LEFT JOIN rb_identity_sessions s ON s.device_id=d.id
   WHERE d.identity_id=$1 GROUP BY d.id ORDER BY d.last_seen_at DESC`,[identityId,currentSessionId]);
 return result.rows.map(x=>({id:x.id,identityId,deviceLabel:x.device_label,platform:x.platform,trustState:x.trust_state,firstSeenAt:x.first_seen_at.toISOString(),lastSeenAt:x.last_seen_at.toISOString(),revokedAt:x.revoked_at?.toISOString()??null,activeSessionCount:Number(x.active_session_count),currentSession:x.current_session??false}));
}
export async function revokeIdentityDevice(identityId:string,deviceId:string):Promise<boolean>{
 const client=await getDatabasePool().connect();
 try{
  await client.query("BEGIN");
  const result=await client.query<{id:string}>("UPDATE rb_identity_devices SET trust_state='blocked',revoked_at=now() WHERE id=$1 AND identity_id=$2 AND revoked_at IS NULL RETURNING id",[deviceId,identityId]);
  if(!result.rows[0]){await client.query("ROLLBACK");return false}
  const sessions=await client.query("UPDATE rb_identity_sessions SET revoked_at=now() WHERE device_id=$1 AND identity_id=$2 AND revoked_at IS NULL",[deviceId,identityId]);
  await appendAuditEventInTransaction(client,{subjectIdentityId:identityId,eventType:"identity.device.revoked",outcome:"success",source:"identity-engine",metadata:{deviceId,revokedSessions:sessions.rowCount??0}});
  await client.query("COMMIT");return true;
 }catch(error){try{await client.query("ROLLBACK")}catch{}throw error}finally{client.release()}
}

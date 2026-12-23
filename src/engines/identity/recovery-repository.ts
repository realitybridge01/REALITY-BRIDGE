import { getDatabasePool } from "../../system/database.js";
import { appendAuditEventInTransaction } from "../audit/repository.js";
import { issueSessionToken } from "./sessions.js";
import { createRecoveryCode, hashRecoveryCode, RECOVERY_CODE_COUNT, RECOVERY_CODE_TTL_DAYS } from "./recovery-codes.js";
export async function issueIdentityRecoveryCodes(identityId: string): Promise<string[]> {
 const client = await getDatabasePool().connect();
 try {
  await client.query("BEGIN");
  const identity = await client.query<{id:string;identity_type:string}>("SELECT id, identity_type FROM rb_identities WHERE id=$1 AND status='active' FOR UPDATE",[identityId]);
  if (!identity.rows[0] || identity.rows[0].identity_type !== "human") throw new Error("active_human_identity_required");
  await client.query("UPDATE rb_identity_recovery_codes SET revoked_at=now() WHERE identity_id=$1 AND consumed_at IS NULL AND revoked_at IS NULL",[identityId]);
  const codes = Array.from({length:RECOVERY_CODE_COUNT},()=>createRecoveryCode());
  for (const item of codes) await client.query("INSERT INTO rb_identity_recovery_codes (identity_id,code_hash,expires_at) VALUES ($1,$2,now()+($3*interval '1 day'))",[identityId,item.codeHash,RECOVERY_CODE_TTL_DAYS]);
  await appendAuditEventInTransaction(client,{subjectIdentityId:identityId,eventType:"identity.recovery_codes.issued",outcome:"success",source:"identity-engine",metadata:{count:codes.length,expiresInDays:RECOVERY_CODE_TTL_DAYS}});
  await client.query("COMMIT");
  return codes.map(item=>item.code);
 } catch(error) { try{await client.query("ROLLBACK")}catch{} throw error; }
 finally {client.release()}
}
export async function recoverIdentityWithCode(code: string): Promise<{identityId:string;sessionId:string;token:string;expiresAt:string}|null> {
 let codeHash:string;
 try {codeHash=hashRecoveryCode(code)} catch {return null}
 const issued=issueSessionToken();
 const client=await getDatabasePool().connect();
 try {
  await client.query("BEGIN");
  const claimed=await client.query<{id:string;identity_id:string}>(
   `UPDATE rb_identity_recovery_codes c SET consumed_at=now()
    FROM rb_identities i
    WHERE c.code_hash=$1 AND c.identity_id=i.id AND c.consumed_at IS NULL
      AND c.revoked_at IS NULL AND c.expires_at>now()
      AND i.status='active' AND i.identity_type='human'
    RETURNING c.id,c.identity_id`,[codeHash]);
  const recovery=claimed.rows[0];
  if(!recovery){await client.query("ROLLBACK");return null}
  await client.query("UPDATE rb_identity_recovery_codes SET revoked_at=now() WHERE identity_id=$1 AND id<>$2 AND consumed_at IS NULL AND revoked_at IS NULL",[recovery.identity_id,recovery.id]);
  await client.query("UPDATE rb_authenticators SET status='revoked',revoked_at=now() WHERE identity_id=$1 AND status='active'",[recovery.identity_id]);
  await client.query("UPDATE rb_identity_sessions SET revoked_at=now() WHERE identity_id=$1 AND revoked_at IS NULL",[recovery.identity_id]);
  const inserted=await client.query<{id:string;expires_at:Date}>("INSERT INTO rb_identity_sessions (identity_id,token_hash,expires_at,device_label) VALUES ($1,$2,$3,'Recovery') RETURNING id,expires_at",[recovery.identity_id,issued.tokenHash,issued.expiresAt]);
  const session=inserted.rows[0];
  if(!session)throw new Error("recovery_session_creation_failed");
  await appendAuditEventInTransaction(client,{subjectIdentityId:recovery.identity_id,eventType:"identity.recovery.completed",outcome:"success",source:"identity-engine",metadata:{recoveryCodeId:recovery.id,sessionId:session.id,authenticatorsRevoked:true,previousSessionsRevoked:true}});
  await client.query("COMMIT");
  return {identityId:recovery.identity_id,sessionId:session.id,token:issued.token,expiresAt:session.expires_at.toISOString()};
 } catch(error){try{await client.query("ROLLBACK")}catch{} throw error}
 finally{client.release()}
}

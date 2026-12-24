import { getDatabasePool } from "../../system/database.js";
import { appendAuditEventInTransaction } from "../audit/repository.js";
import { hashPassword } from "./credentials.js";
import { issueSessionToken } from "./sessions.js";

export interface RegisterHumanInput {
  handle: string;
  displayName: string;
  email?: string | null;
  password: string;
  deviceLabel?: string | null;
}
export type RegisterHumanResult =
  | { ok: true; identity: { id: string; handle: string; displayName: string }; session: { id: string; token: string; expiresAt: string } }
  | { ok: false; reason: "invalid_input" | "handle_or_email_unavailable" };

export async function registerHumanIdentity(input: RegisterHumanInput): Promise<RegisterHumanResult> {
  const handle = input.handle.trim();
  const displayName = input.displayName.trim();
  const email = input.email?.trim().toLowerCase() || null;
  if (!/^[a-zA-Z0-9_]{3,32}$/.test(handle) ||
      displayName.length < 1 || displayName.length > 80 ||
      (email !== null && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) ||
      typeof input.password !== "string" || input.password.length < 12 || input.password.length > 256 ||
      (input.deviceLabel !== undefined && input.deviceLabel !== null && typeof input.deviceLabel !== "string")) {
    return { ok: false, reason: "invalid_input" };
  }

  const passwordHash = await hashPassword(input.password);
  const issued = issueSessionToken();
  const db = await getDatabasePool().connect();
  try {
    await db.query("BEGIN");
    const identity = await db.query<{ id: string }>(
      "INSERT INTO rb_identities(identity_type,status) VALUES('human','active') RETURNING id"
    );
    const identityId = identity.rows[0]?.id;
    if (!identityId) throw new Error("identity_registration_failed");
    await db.query(
      `INSERT INTO rb_identity_profiles(identity_id,handle,display_name,email)
       VALUES($1,$2,$3,$4)`,
      [identityId,handle,displayName,email],
    );
    await db.query(
      "INSERT INTO rb_identity_credentials(identity_id,password_hash) VALUES($1,$2)",
      [identityId,passwordHash],
    );
    const session = await db.query<{ id: string; expires_at: Date }>(
      `INSERT INTO rb_identity_sessions(identity_id,token_hash,expires_at,device_label)
       VALUES($1,$2,$3,$4) RETURNING id,expires_at`,
      [identityId,issued.tokenHash,issued.expiresAt,
       typeof input.deviceLabel === "string" ? input.deviceLabel.slice(0,120) : "REALITY BRIDGE Web"],
    );
    const row = session.rows[0];
    if (!row) throw new Error("identity_session_creation_failed");
    await appendAuditEventInTransaction(db,{
      actorIdentityId: identityId,subjectIdentityId: identityId,
      eventType:"identity.registered",outcome:"success",source:"identity-engine",
      metadata:{identityType:"human",sessionId:row.id},
    });
    await db.query("COMMIT");
    return {ok:true,identity:{id:identityId,handle,displayName},
      session:{id:row.id,token:issued.token,expiresAt:row.expires_at.toISOString()}};
  } catch (error) {
    try { await db.query("ROLLBACK"); } catch {}
    const code = error && typeof error === "object" && "code" in error ? String((error as {code:unknown}).code) : "";
    if (code === "23505") return {ok:false,reason:"handle_or_email_unavailable"};
    throw error;
  } finally { db.release(); }
}

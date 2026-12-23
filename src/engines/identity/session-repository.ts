import { getDatabasePool } from "../../system/database.js";
import { appendAuditEventInTransaction } from "../audit/repository.js";
import { issueSessionToken, hashSessionToken } from "./sessions.js";

export interface CreatedSession {
  sessionId: string;
  token: string;
  expiresAt: string;
}

export async function createSession(
  identityId: string,
  deviceLabel: string | null = null,
): Promise<CreatedSession> {
  const issued = issueSessionToken();
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ id: string; expires_at: Date }>(
      `INSERT INTO rb_identity_sessions (identity_id, token_hash, expires_at, device_label)
       SELECT id, $2, $3, $4
       FROM rb_identities
       WHERE id = $1 AND status = 'active'
       RETURNING id, expires_at`,
      [identityId, issued.tokenHash, issued.expiresAt, deviceLabel],
    );
    const row = result.rows[0];
    if (!row) throw new Error("identity_not_active_or_not_found");
    await appendAuditEventInTransaction(client, {
      subjectIdentityId: identityId, eventType: "identity.session.created",
      outcome: "success", source: "identity-engine", metadata: { sessionId: row.id },
    });
    await client.query("COMMIT");
    return { sessionId: row.id, token: issued.token, expiresAt: row.expires_at.toISOString() };
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
    throw error;
  } finally { client.release(); }
}

export async function findActiveSession(token: string): Promise<{
  sessionId: string;
  identityId: string;
  expiresAt: string;
} | null> {
  const tokenHash = hashSessionToken(token);
  if (!tokenHash) return null;
  const result = await getDatabasePool().query<{
    session_id: string; identity_id: string; expires_at: Date;
  }>(
    `SELECT s.id AS session_id, s.identity_id, s.expires_at
     FROM rb_identity_sessions s
     JOIN rb_identities i ON i.id = s.identity_id
     WHERE s.token_hash = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > now()
       AND i.status = 'active'
     LIMIT 1`,
    [tokenHash],
  );
  const row = result.rows[0];
  if (!row) return null;
  await getDatabasePool().query(
    "UPDATE rb_identity_sessions SET last_used_at = now() WHERE id = $1",
    [row.session_id],
  );
  return {
    sessionId: row.session_id,
    identityId: row.identity_id,
    expiresAt: row.expires_at.toISOString(),
  };
}

export async function revokeSession(token: string): Promise<boolean> {
  const tokenHash = hashSessionToken(token);
  if (!tokenHash) return false;
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ identity_id: string }>(
      `UPDATE rb_identity_sessions SET revoked_at = now()
       WHERE token_hash = $1 AND revoked_at IS NULL RETURNING identity_id`, [tokenHash]);
    const row = result.rows[0];
    if (row) await appendAuditEventInTransaction(client, { subjectIdentityId: row.identity_id, eventType: "identity.session.revoked", outcome: "success", source: "identity-engine" });
    await client.query("COMMIT");
    return result.rowCount === 1;
  } catch (error) { try { await client.query("ROLLBACK"); } catch { /* preserve original error */ } throw error; }
  finally { client.release(); }
}

export async function revokeAllIdentitySessions(identityId: string): Promise<number> {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `UPDATE rb_identity_sessions SET revoked_at = now()
       WHERE identity_id = $1 AND revoked_at IS NULL`, [identityId]);
    if ((result.rowCount ?? 0) > 0) await appendAuditEventInTransaction(client, { subjectIdentityId: identityId, eventType: "identity.sessions.revoked_all", outcome: "success", source: "identity-engine", metadata: { count: result.rowCount ?? 0 } });
    await client.query("COMMIT");
    return result.rowCount ?? 0;
  } catch (error) { try { await client.query("ROLLBACK"); } catch { /* preserve original error */ } throw error; }
  finally { client.release(); }
}

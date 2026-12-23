import { getDatabasePool } from "../../system/database.js";
import { appendAuditEventInTransaction } from "../audit/repository.js";

export async function createPasswordCredential(identityId: string, passwordHash: string): Promise<void> {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO rb_identity_credentials (identity_id, password_hash)
       VALUES ($1, $2)`,
      [identityId, passwordHash],
    );
    await appendAuditEventInTransaction(client, {
      subjectIdentityId: identityId, eventType: "identity.credential.created",
      outcome: "success", source: "identity-engine",
    });
    await client.query("COMMIT");
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
    throw error;
  } finally { client.release(); }
}

export async function findPasswordHash(identityId: string): Promise<string | null> {
  const result = await getDatabasePool().query<{ password_hash: string }>(
    "SELECT password_hash FROM rb_identity_credentials WHERE identity_id = $1",
    [identityId],
  );
  return result.rows[0]?.password_hash ?? null;
}

export async function replacePasswordHash(identityId: string, passwordHash: string): Promise<boolean> {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `UPDATE rb_identity_credentials
       SET password_hash = $2, password_updated_at = now(), updated_at = now()
       WHERE identity_id = $1`,
      [identityId, passwordHash],
    );
    if (result.rowCount === 1) {
      await appendAuditEventInTransaction(client, {
        subjectIdentityId: identityId, eventType: "identity.credential.changed",
        outcome: "success", source: "identity-engine",
      });
    }
    await client.query("COMMIT");
    return result.rowCount === 1;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
    throw error;
  } finally { client.release(); }
}

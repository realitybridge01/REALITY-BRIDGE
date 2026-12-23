import { getDatabasePool } from "../../system/database.js";

export async function createPasswordCredential(identityId: string, passwordHash: string): Promise<void> {
  await getDatabasePool().query(
    `INSERT INTO rb_identity_credentials (identity_id, password_hash)
     VALUES ($1, $2)`,
    [identityId, passwordHash],
  );
}

export async function findPasswordHash(identityId: string): Promise<string | null> {
  const result = await getDatabasePool().query<{ password_hash: string }>(
    "SELECT password_hash FROM rb_identity_credentials WHERE identity_id = $1",
    [identityId],
  );
  return result.rows[0]?.password_hash ?? null;
}

export async function replacePasswordHash(identityId: string, passwordHash: string): Promise<boolean> {
  const result = await getDatabasePool().query(
    `UPDATE rb_identity_credentials
     SET password_hash = $2, password_updated_at = now(), updated_at = now()
     WHERE identity_id = $1`,
    [identityId, passwordHash],
  );
  return result.rowCount === 1;
}

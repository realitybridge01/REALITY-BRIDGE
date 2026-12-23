import type { QueryResultRow } from "pg";
import { getDatabasePool } from "../../system/database.js";
import { appendAuditEventInTransaction } from "../audit/repository.js";
import { assertIdentityStatusTransition } from "./lifecycle.js";
import type { CreateIdentityInput, IdentityRecord, IdentityStatus, IdentityType } from "./types.js";

interface IdentityRow extends QueryResultRow {
  id: string;
  identity_type: IdentityType;
  status: IdentityStatus;
  handle: string;
  display_name: string;
  email: string | null;
  phone: string | null;
  created_at: Date;
  updated_at: Date;
}

function toIdentity(row: IdentityRow): IdentityRecord {
  return {
    id: row.id,
    identityType: row.identity_type,
    status: row.status,
    handle: row.handle,
    displayName: row.display_name,
    email: row.email,
    phone: row.phone,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const SELECT_IDENTITY = `
  SELECT i.id, i.identity_type, i.status,
         p.handle, p.display_name, p.email, p.phone,
         i.created_at, i.updated_at
  FROM rb_identities i
  JOIN rb_identity_profiles p ON p.identity_id = i.id
`;

export async function createIdentity(input: CreateIdentityInput): Promise<IdentityRecord> {
  const db = getDatabasePool();
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const identity = await client.query<{ id: string }>(
      "INSERT INTO rb_identities (identity_type, status) VALUES ($1, 'pending') RETURNING id",
      [input.identityType],
    );
    const id = identity.rows[0]?.id;
    if (!id) throw new Error("identity_insert_failed");

    await client.query(
      `INSERT INTO rb_identity_profiles
         (identity_id, handle, display_name, email, phone)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, input.handle, input.displayName, input.email ?? null, input.phone ?? null],
    );

    const result = await client.query<IdentityRow>(
      SELECT_IDENTITY + " WHERE i.id = $1",
      [id],
    );
    const row = result.rows[0];
    if (!row) throw new Error("identity_read_after_create_failed");
    await appendAuditEventInTransaction(client, { subjectIdentityId: id, eventType: "identity.created", outcome: "success", source: "identity-engine", metadata: { identityType: input.identityType } });
    await client.query("COMMIT");
    return toIdentity(row);
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
    throw error;
  } finally {
    client.release();
  }
}

export async function findIdentityById(id: string): Promise<IdentityRecord | null> {
  const result = await getDatabasePool().query<IdentityRow>(
    SELECT_IDENTITY + " WHERE i.id = $1",
    [id],
  );
  return result.rows[0] ? toIdentity(result.rows[0]) : null;
}

export async function findIdentityByHandle(handle: string): Promise<IdentityRecord | null> {
  const result = await getDatabasePool().query<IdentityRow>(
    SELECT_IDENTITY + " WHERE lower(p.handle) = lower($1)",
    [handle],
  );
  return result.rows[0] ? toIdentity(result.rows[0]) : null;
}

export async function updateIdentityStatus(
  id: string,
  expected: IdentityStatus,
  next: IdentityStatus,
): Promise<IdentityRecord | null> {
  assertIdentityStatusTransition(expected, next);
  const db = getDatabasePool();
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const update = await client.query(
      `UPDATE rb_identities
       SET status = $3, updated_at = now()
       WHERE id = $1 AND status = $2`,
      [id, expected, next],
    );
    if (update.rowCount !== 1) {
      await client.query("ROLLBACK");
      return null;
    }
    const result = await client.query<IdentityRow>(
      SELECT_IDENTITY + " WHERE i.id = $1",
      [id],
    );
    await appendAuditEventInTransaction(client, { subjectIdentityId: id, eventType: "identity.status.changed", outcome: "success", source: "identity-engine", metadata: { previousStatus: expected, nextStatus: next } });
    await client.query("COMMIT");
    return result.rows[0] ? toIdentity(result.rows[0]) : null;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
    throw error;
  } finally {
    client.release();
  }
}

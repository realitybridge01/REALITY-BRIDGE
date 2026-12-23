import { randomUUID } from "node:crypto";
import type { QueryResultRow } from "pg";
import { getDatabasePool } from "../../system/database.js";
import { calculateAuditHash, verifyAuditChain, type AuditHashInput } from "./hash-chain.js";

export type AuditOutcome = "success" | "failure" | "denied";

export interface AppendAuditEventInput {
  actorIdentityId?: string | null;
  subjectIdentityId?: string | null;
  eventType: string;
  outcome: AuditOutcome;
  requestId?: string | null;
  source: string;
  metadata?: Record<string, unknown>;
}

export interface AuditEvent extends AuditHashInput {
  sequence: string;
  eventHash: string;
}

interface AuditRow extends QueryResultRow {
  sequence: string;
  id: string;
  occurred_at: Date;
  actor_identity_id: string | null;
  subject_identity_id: string | null;
  event_type: string;
  outcome: AuditOutcome;
  request_id: string | null;
  source: string;
  metadata: Record<string, unknown>;
  previous_hash: string | null;
  event_hash: string;
}

function toAuditEvent(row: AuditRow): AuditEvent {
  return {
    sequence: row.sequence,
    id: row.id,
    occurredAt: row.occurred_at.toISOString(),
    actorIdentityId: row.actor_identity_id,
    subjectIdentityId: row.subject_identity_id,
    eventType: row.event_type,
    outcome: row.outcome,
    requestId: row.request_id,
    source: row.source,
    metadata: row.metadata,
    previousHash: row.previous_hash,
    eventHash: row.event_hash,
  };
}

function validateInput(input: AppendAuditEventInput): void {
  if (!/^[a-z][a-z0-9_.:-]{2,127}$/.test(input.eventType)) throw new Error("invalid_audit_event_type");
  if (!["success", "failure", "denied"].includes(input.outcome)) throw new Error("invalid_audit_outcome");
  if (!/^[a-z][a-z0-9_.-]{1,63}$/.test(input.source)) throw new Error("invalid_audit_source");
  if (input.requestId && input.requestId.length > 128) throw new Error("invalid_audit_request_id");
  const metadata = input.metadata ?? {};
  let serialized: string;
  try {
    serialized = JSON.stringify(metadata);
  } catch {
    throw new Error("invalid_audit_metadata");
  }
  if (typeof serialized !== "string" || serialized.length > 4096) throw new Error("audit_metadata_too_large");
  const forbidden = /password|credential|secret|token|authorization|cookie|private.?key/i;
  if (Object.keys(metadata).some((key) => forbidden.test(key))) throw new Error("sensitive_audit_metadata_key");
}

export async function appendAuditEventInTransaction(
  client: import("pg").PoolClient,
  input: AppendAuditEventInput,
): Promise<AuditEvent> {
  validateInput(input);
  // Transaction-scoped global lock prevents concurrent chain forks.
  await client.query("SELECT pg_advisory_xact_lock(824731905)");
  const previous = await client.query<{ event_hash: string | null }>(
    "SELECT event_hash FROM rb_audit_events ORDER BY sequence DESC LIMIT 1",
  );
  const event: AuditHashInput = {
    id: randomUUID(),
    occurredAt: new Date().toISOString(),
    actorIdentityId: input.actorIdentityId ?? null,
    subjectIdentityId: input.subjectIdentityId ?? null,
    eventType: input.eventType,
    outcome: input.outcome,
    requestId: input.requestId ?? null,
    source: input.source,
    metadata: input.metadata ?? {},
    previousHash: previous.rows[0]?.event_hash ?? null,
  };
  const eventHash = calculateAuditHash(event);
  const inserted = await client.query<AuditRow>(
    `INSERT INTO rb_audit_events
      (id, occurred_at, actor_identity_id, subject_identity_id, event_type,
       outcome, request_id, source, metadata, previous_hash, event_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)
     RETURNING sequence, id, occurred_at, actor_identity_id, subject_identity_id,
       event_type, outcome, request_id, source, metadata, previous_hash, event_hash`,
    [event.id, event.occurredAt, event.actorIdentityId, event.subjectIdentityId,
     event.eventType, event.outcome, event.requestId, event.source,
     JSON.stringify(event.metadata), event.previousHash, eventHash],
  );
  const row = inserted.rows[0];
  if (!row) throw new Error("audit_insert_failed");
  return toAuditEvent(row);
}

export async function appendAuditEvent(input: AppendAuditEventInput): Promise<AuditEvent> {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const event = await appendAuditEventInTransaction(client, input);
    await client.query("COMMIT");
    return event;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* preserve original failure */ }
    throw error;
  } finally {
    client.release();
  }
}

export async function verifyStoredAuditChain(): Promise<ReturnType<typeof verifyAuditChain>> {
  const result = await getDatabasePool().query<AuditRow>(
    `SELECT sequence, id, occurred_at, actor_identity_id, subject_identity_id,
       event_type, outcome, request_id, source, metadata, previous_hash, event_hash
     FROM rb_audit_events ORDER BY sequence ASC`,
  );
  return verifyAuditChain(result.rows.map((row) => toAuditEvent(row)));
}

export async function listAuditEvents(limit = 100): Promise<AuditEvent[]> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new Error("invalid_audit_limit");
  const result = await getDatabasePool().query<AuditRow>(
    `SELECT sequence, id, occurred_at, actor_identity_id, subject_identity_id,
       event_type, outcome, request_id, source, metadata, previous_hash, event_hash
     FROM rb_audit_events ORDER BY sequence DESC LIMIT $1`,
    [limit],
  );
  return result.rows.map(toAuditEvent);
}

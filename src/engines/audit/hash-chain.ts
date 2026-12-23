import { createHash } from "node:crypto";

export interface AuditHashInput {
  id: string;
  occurredAt: string;
  actorIdentityId: string | null;
  subjectIdentityId: string | null;
  eventType: string;
  outcome: "success" | "failure" | "denied";
  requestId: string | null;
  source: string;
  metadata: Record<string, unknown>;
  previousHash: string | null;
}

export function canonicalAuditPayload(event: AuditHashInput): string {
  return JSON.stringify({
    id: event.id,
    occurredAt: event.occurredAt,
    actorIdentityId: event.actorIdentityId,
    subjectIdentityId: event.subjectIdentityId,
    eventType: event.eventType,
    outcome: event.outcome,
    requestId: event.requestId,
    source: event.source,
    metadata: event.metadata,
    previousHash: event.previousHash,
  });
}

export function calculateAuditHash(event: AuditHashInput): string {
  return createHash("sha256").update(canonicalAuditPayload(event), "utf8").digest("hex");
}

export function verifyAuditChain(events: readonly (AuditHashInput & { eventHash: string })[]): {
  valid: boolean;
  checked: number;
  invalidEventId?: string;
  reason?: "previous_hash_mismatch" | "event_hash_mismatch";
} {
  let previousHash: string | null = null;
  for (const event of events) {
    if (event.previousHash !== previousHash) {
      return { valid: false, checked: events.indexOf(event), invalidEventId: event.id, reason: "previous_hash_mismatch" };
    }
    if (calculateAuditHash(event) !== event.eventHash) {
      return { valid: false, checked: events.indexOf(event), invalidEventId: event.id, reason: "event_hash_mismatch" };
    }
    previousHash = event.eventHash;
  }
  return { valid: true, checked: events.length };
}

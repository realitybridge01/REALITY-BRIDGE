import test from "node:test";
import assert from "node:assert/strict";
import { calculateAuditHash, verifyAuditChain } from "../dist/engines/audit/hash-chain.js";

function event(id, previousHash = null) {
  return {
    id,
    occurredAt: "2026-12-23T12:00:00.000Z",
    actorIdentityId: null,
    subjectIdentityId: null,
    eventType: "identity.login",
    outcome: "success",
    requestId: null,
    source: "identity-engine",
    metadata: { method: "password" },
    previousHash,
  };
}

test("audit hash is deterministic", () => {
  assert.equal(calculateAuditHash(event("event-1")), calculateAuditHash(event("event-1")));
});

test("audit chain verifies ordered events", () => {
  const first = event("event-1");
  const firstHash = calculateAuditHash(first);
  const second = event("event-2", firstHash);
  const chain = [
    { ...first, eventHash: firstHash },
    { ...second, eventHash: calculateAuditHash(second) },
  ];
  assert.deepEqual(verifyAuditChain(chain), { valid: true, checked: 2 });
});

test("audit chain detects modified payload", () => {
  const first = event("event-1");
  const chain = [{ ...first, metadata: { method: "tampered" }, eventHash: calculateAuditHash(first) }];
  assert.equal(verifyAuditChain(chain).valid, false);
  assert.equal(verifyAuditChain(chain).reason, "event_hash_mismatch");
});

test("audit chain detects broken predecessor", () => {
  const first = event("event-1", "f".repeat(64));
  const chain = [{ ...first, eventHash: calculateAuditHash(first) }];
  assert.equal(verifyAuditChain(chain).reason, "previous_hash_mismatch");
});

import test from "node:test";
import assert from "node:assert/strict";
import { hashSessionToken, issueSessionToken, SESSION_TTL_SECONDS } from "../dist/engines/identity/sessions.js";

test("session tokens are random, opaque, and stored through SHA-256 digests", () => {
  const first = issueSessionToken(new Date("2026-12-23T12:00:00.000Z"));
  const second = issueSessionToken(new Date("2026-12-23T12:00:00.000Z"));
  assert.notEqual(first.token, second.token);
  assert.equal(first.token.length, 43);
  assert.equal(first.tokenHash, hashSessionToken(first.token));
  assert.notEqual(first.token, first.tokenHash);
});

test("session tokens expire after the configured absolute lifetime", () => {
  const now = new Date("2026-12-23T12:00:00.000Z");
  const issued = issueSessionToken(now);
  assert.equal(issued.expiresAt.getTime() - now.getTime(), SESSION_TTL_SECONDS * 1000);
});

test("malformed session tokens are rejected before database lookup", () => {
  assert.equal(hashSessionToken("invalid"), null);
  assert.equal(hashSessionToken("!".repeat(43)), null);
});

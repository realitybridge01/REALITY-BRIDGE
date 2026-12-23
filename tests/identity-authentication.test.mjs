import test from "node:test";
import assert from "node:assert/strict";
import { normalizeLoginIdentifier } from "../dist/engines/identity/authentication.js";

test("normalizes handle and email identifiers", () => {
  assert.equal(normalizeLoginIdentifier("  Namiel_01 "), "namiel_01");
  assert.equal(normalizeLoginIdentifier(" PERSON@EXAMPLE.COM "), "person@example.com");
});

test("rejects empty, whitespace-containing, non-string, and oversized identifiers", () => {
  assert.equal(normalizeLoginIdentifier("   "), null);
  assert.equal(normalizeLoginIdentifier("two words"), null);
  assert.equal(normalizeLoginIdentifier(null), null);
  assert.equal(normalizeLoginIdentifier("a".repeat(255)), null);
});

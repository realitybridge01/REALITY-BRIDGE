import test from "node:test";
import assert from "node:assert/strict";
import {
  canTransitionIdentityStatus,
  assertIdentityStatusTransition,
} from "../dist/engines/identity/lifecycle.js";

test("allows pending identity activation", () => {
  assert.equal(canTransitionIdentityStatus("pending", "active"), true);
});

test("allows suspension and reactivation", () => {
  assert.equal(canTransitionIdentityStatus("active", "suspended"), true);
  assert.equal(canTransitionIdentityStatus("suspended", "active"), true);
});

test("closed identity is terminal", () => {
  assert.equal(canTransitionIdentityStatus("closed", "active"), false);
  assert.throws(() => assertIdentityStatusTransition("closed", "active"),
    /identity_status_transition_forbidden/);
});

test("rejects direct pending to active? no: transition is explicitly permitted", () => {
  assert.equal(canTransitionIdentityStatus("pending", "active"), true);
});

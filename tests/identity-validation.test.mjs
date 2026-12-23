import test from "node:test";
import assert from "node:assert/strict";
import { validateCreateIdentity } from "../dist/engines/identity/types.js";

test("accepts a human identity", () => {
  const result = validateCreateIdentity({
    identityType: "human",
    handle: "namiel_01",
    displayName: "Namiel",
    email: "person@example.com",
  });
  assert.equal(result.valid, true);
});

test("accepts an artificial identity without contact details", () => {
  const result = validateCreateIdentity({
    identityType: "artificial",
    handle: "rb_agent_01",
    displayName: "Bridge Agent",
  });
  assert.equal(result.valid, true);
});

test("rejects invalid identity type", () => {
  const result = validateCreateIdentity({
    identityType: "bot",
    handle: "agent_01",
    displayName: "Agent",
  });
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("identity_type_invalid"));
});

test("rejects malformed handle and email", () => {
  const result = validateCreateIdentity({
    identityType: "human",
    handle: "x",
    displayName: "Person",
    email: "not-an-email",
  });
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("handle_invalid"));
  assert.ok(result.errors.includes("email_invalid"));
});

test("rejects empty display name", () => {
  const result = validateCreateIdentity({
    identityType: "human",
    handle: "valid_handle",
    displayName: "   ",
  });
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("display_name_invalid"));
});

import test from "node:test";
import assert from "node:assert/strict";
import { assertPermission, assertRoleGrantAllowed, hasPermission } from "../dist/engines/authorization/policy.js";

test("permission lookup is exact", () => {
  const context = { actorIdentityId: "actor", permissions: ["world:read"] };
  assert.equal(hasPermission(context, "world:read"), true);
  assert.equal(hasPermission(context, "world:write"), false);
});

test("missing permissions are denied", () => {
  assert.throws(
    () => assertPermission({ actorIdentityId: "actor", permissions: [] }, "identity:manage"),
    /authorization_permission_denied/,
  );
});

test("an identity cannot grant a role to itself", () => {
  assert.throws(
    () => assertRoleGrantAllowed(
      { actorIdentityId: "same", permissions: ["authorization:role:grant", "world:read"] },
      "same",
      ["world:read"],
    ),
    /authorization_self_grant_forbidden/,
  );
});

test("delegation cannot exceed the actor's permissions", () => {
  assert.throws(
    () => assertRoleGrantAllowed(
      { actorIdentityId: "actor", permissions: ["authorization:role:grant", "world:read"] },
      "target",
      ["identity:manage"],
    ),
    /authorization_cannot_delegate_unheld_permission/,
  );
});

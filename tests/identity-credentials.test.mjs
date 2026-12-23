import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword } from "../dist/engines/identity/credentials.js";

test("password hashes are salted and verify the original password", async () => {
  const first = await hashPassword("correct horse battery staple");
  const second = await hashPassword("correct horse battery staple");
  assert.notEqual(first, second);
  assert.equal(await verifyPassword("correct horse battery staple", first), true);
  assert.equal(await verifyPassword("incorrect password", first), false);
});

test("password hashing rejects passwords outside the accepted length", async () => {
  await assert.rejects(() => hashPassword("short"), /password_length_invalid/);
  await assert.rejects(() => hashPassword("x".repeat(257)), /password_length_invalid/);
});

test("password verification rejects malformed and unsupported encodings", async () => {
  assert.equal(await verifyPassword("anything at all", "not-a-hash"), false);
  assert.equal(await verifyPassword("anything at all", "scrypt$v2$16384$8$1$abc$def"), false);
});

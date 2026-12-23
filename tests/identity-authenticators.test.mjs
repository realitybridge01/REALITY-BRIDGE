import test from "node:test";
import assert from "node:assert/strict";
import {
  createWebAuthnChallenge, hashWebAuthnChallenge,
  validateNewAuthenticator, validateWebAuthnRelyingParty,
} from "../dist/engines/identity/authenticators.js";

const validCredential = () => ({
  credentialId: "a".repeat(43),
  publicKey: new Uint8Array(64),
  signCount: 0,
  transports: ["internal", "hybrid"],
  userVerified: true,
});

test("WebAuthn challenges are unpredictable, URL-safe, and stored as digests", () => {
  const first = createWebAuthnChallenge();
  const second = createWebAuthnChallenge();
  assert.match(first.challenge, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first.challenge, second.challenge);
  assert.equal(first.challengeHash, hashWebAuthnChallenge(first.challenge));
  assert.notEqual(first.challenge, first.challengeHash);
});

test("malformed and short challenges are rejected", () => {
  assert.throws(() => hashWebAuthnChallenge("short"), /invalid_webauthn_challenge/);
});

test("authenticator input requires valid public key material and user verification flag", () => {
  assert.equal(validateNewAuthenticator(validCredential()).valid, true);
  assert.equal(validateNewAuthenticator({ ...validCredential(), publicKey: new Uint8Array(8) }).valid, false);
  assert.equal(validateNewAuthenticator({ ...validCredential(), transports: ["carrier-pigeon"] }).valid, false);
  assert.equal(validateNewAuthenticator({ ...validCredential(), userVerified: undefined }).valid, false);
});

test("RP ID must match the exact trusted origin host boundary", () => {
  assert.equal(validateWebAuthnRelyingParty("example.com", "https://login.example.com").valid, true);
  assert.equal(validateWebAuthnRelyingParty("example.com", "https://example.com.evil.test").valid, false);
  assert.equal(validateWebAuthnRelyingParty("example.com", "http://example.com").valid, false);
  assert.equal(validateWebAuthnRelyingParty("localhost", "http://localhost:3000").valid, true);
});

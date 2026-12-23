import {
  generateAuthenticationOptions, generateRegistrationOptions,
  verifyAuthenticationResponse, verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { getDatabasePool } from "../../system/database.js";
import { issueSessionToken } from "./sessions.js";
import { validateWebAuthnRelyingParty } from "./authenticators.js";
import {
  consumeAuthenticatorChallenge, issueAuthenticatorChallenge,
  recordVerifiedAuthenticatorUse, registerVerifiedAuthenticator,
} from "./authenticator-repository.js";

function webAuthnConfig(): { rpId: string; rpName: string; origin: string } {
  const rpId = process.env.RB_WEBAUTHN_RP_ID;
  const rpName = process.env.RB_WEBAUTHN_RP_NAME ?? "REALITY BRIDGE";
  const origin = process.env.RB_WEBAUTHN_ORIGIN;
  if (!rpId || !origin) throw new Error("webauthn_not_configured");
  const validated = validateWebAuthnRelyingParty(rpId, origin);
  if (!validated.valid) throw new Error("webauthn_configuration_invalid");
  return { rpId: validated.rpId, rpName, origin: validated.origin };
}

export async function createRegistrationOptions(identityId: string, deviceLabel?: string | null) {
  const config = webAuthnConfig();
  const identity = await getDatabasePool().query<{ handle: string; display_name: string; identity_type: string; status: string }>(
    `SELECT p.handle, p.display_name, i.identity_type, i.status
     FROM rb_identities i JOIN rb_identity_profiles p ON p.identity_id = i.id
     WHERE i.id = $1`, [identityId],
  );
  const user = identity.rows[0];
  if (!user || user.status !== "active" || user.identity_type !== "human") {
    throw new Error("active_human_identity_required");
  }
  const existing = await getDatabasePool().query<{ credential_id: string; transports: string[] }>(
    "SELECT credential_id, transports FROM rb_authenticators WHERE identity_id = $1 AND status = 'active'",
    [identityId],
  );
  const options = await generateRegistrationOptions({
    rpName: config.rpName,
    rpID: config.rpId,
    userName: user.handle,
    userDisplayName: user.display_name,
    userID: Buffer.from(identityId.replace(/-/g, ""), "hex"),
    attestationType: "none",
    excludeCredentials: existing.rows.map((row) => ({
      id: row.credential_id, transports: row.transports as never,
    })),
    authenticatorSelection: {
      residentKey: "preferred",
      userVerification: "required",
    },
  });
  const challenge = await issueAuthenticatorChallenge({
    identityId, purpose: "registration", rpId: config.rpId,
    origin: config.origin, challenge: options.challenge,
  });
  return { ...options, challengeId: challenge.challengeId, expiresAt: challenge.expiresAt,
    deviceLabel: typeof deviceLabel === "string" ? deviceLabel.slice(0, 120) : null };
}

export async function verifyRegistration(identityId: string, challengeId: string, response: unknown, deviceLabel?: string | null) {
  const config = webAuthnConfig();
  if (!response || typeof response !== "object" || Array.isArray(response)) throw new Error("invalid_webauthn_response");
  const body = response as { response?: { clientDataJSON?: string } };
  const clientData = body.response?.clientDataJSON;
  if (typeof clientData !== "string") throw new Error("invalid_webauthn_response");
  const decoded = Buffer.from(clientData, "base64url").toString("utf8");
  let challengeValue: unknown;
  try { challengeValue = (JSON.parse(decoded) as { challenge?: unknown }).challenge; } catch { throw new Error("invalid_webauthn_response"); }
  if (typeof challengeValue !== "string") throw new Error("invalid_webauthn_response");
  const context = await consumeAuthenticatorChallenge(challengeId, challengeValue, "registration");
  if (!context || context.identityId !== identityId || context.rpId !== config.rpId || context.origin !== config.origin) {
    throw new Error("webauthn_challenge_invalid");
  }
  const verification = await verifyRegistrationResponse({
    response: response as never,
    expectedChallenge: challengeValue,
    expectedOrigin: context.origin,
    expectedRPID: context.rpId,
    requireUserVerification: true,
  });
  if (!verification.verified || !verification.registrationInfo) throw new Error("webauthn_registration_not_verified");
  const info = verification.registrationInfo;
  const credential = info.credential;
  return registerVerifiedAuthenticator(identityId, {
    credentialId: credential.id,
    publicKey: credential.publicKey,
    signCount: credential.counter,
    transports: credential.transports ?? [],
    deviceLabel,
    aaguid: info.aaguid,
    backedUp: info.credentialBackedUp,
    backupEligible: info.credentialDeviceType === "multiDevice",
    userVerified: true,
  });
}

export async function createPasswordlessAuthenticationOptions() {
  const config = webAuthnConfig();
  const options = await generateAuthenticationOptions({
    rpID: config.rpId,
    userVerification: "required",
  });
  const challenge = await issueAuthenticatorChallenge({
    purpose: "authentication", rpId: config.rpId,
    origin: config.origin, challenge: options.challenge,
  });
  return { ...options, challengeId: challenge.challengeId, expiresAt: challenge.expiresAt };
}

export async function verifyPasswordlessAuthentication(challengeId: string, response: unknown) {
  const config = webAuthnConfig();
  if (!response || typeof response !== "object" || Array.isArray(response)) throw new Error("invalid_webauthn_response");
  const body = response as { id?: unknown; response?: { clientDataJSON?: string } };
  if (typeof body.id !== "string" || typeof body.response?.clientDataJSON !== "string") {
    throw new Error("invalid_webauthn_response");
  }
  const decoded = Buffer.from(body.response.clientDataJSON, "base64url").toString("utf8");
  let challengeValue: unknown;
  try { challengeValue = (JSON.parse(decoded) as { challenge?: unknown }).challenge; } catch { throw new Error("invalid_webauthn_response"); }
  if (typeof challengeValue !== "string") throw new Error("invalid_webauthn_response");
  const context = await consumeAuthenticatorChallenge(challengeId, challengeValue, "authentication");
  if (!context || context.rpId !== config.rpId || context.origin !== config.origin) throw new Error("webauthn_challenge_invalid");

  const found = await getDatabasePool().query<{
    id: string; identity_id: string; credential_id: string; public_key: Buffer;
    sign_count: string; transports: string[]; identity_status: string; identity_type: string;
  }>(
    `SELECT a.id, a.identity_id, a.credential_id, a.public_key, a.sign_count,
       a.transports, i.status AS identity_status, i.identity_type
     FROM rb_authenticators a JOIN rb_identities i ON i.id = a.identity_id
     WHERE a.credential_id = $1 AND a.status = 'active'`, [body.id],
  );
  const credential = found.rows[0];
  if (!credential || credential.identity_status !== "active" || credential.identity_type !== "human") {
    throw new Error("invalid_webauthn_credentials");
  }
  const verification = await verifyAuthenticationResponse({
    response: response as never,
    expectedChallenge: challengeValue,
    expectedOrigin: context.origin,
    expectedRPID: context.rpId,
    credential: {
      id: credential.credential_id,
      publicKey: new Uint8Array(credential.public_key),
      counter: Number(credential.sign_count),
      transports: credential.transports as never,
    },
    requireUserVerification: true,
  });
  if (!verification.verified) throw new Error("webauthn_authentication_not_verified");
  const updated = await recordVerifiedAuthenticatorUse({
    authenticatorId: credential.id,
    identityId: credential.identity_id,
    newSignCount: verification.authenticationInfo.newCounter,
    backedUp: verification.authenticationInfo.credentialBackedUp,
  });
  if (!updated) throw new Error("authenticator_revoked_or_counter_anomaly");

  const issued = issueSessionToken();
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const active = await client.query<{ id: string }>(
      "SELECT id FROM rb_identities WHERE id = $1 AND status = 'active' FOR SHARE",
      [credential.identity_id],
    );
    if (!active.rows[0]) throw new Error("identity_not_active");
    const inserted = await client.query<{ id: string; expires_at: Date }>(
      `INSERT INTO rb_identity_sessions (identity_id, token_hash, expires_at, device_label)
       VALUES ($1, $2, $3, $4) RETURNING id, expires_at`,
      [credential.identity_id, issued.tokenHash, issued.expiresAt, "Passkey"],
    );
    const session = inserted.rows[0];
    if (!session) throw new Error("session_insert_failed");
    const { appendAuditEventInTransaction } = await import("../audit/repository.js");
    await appendAuditEventInTransaction(client, {
      subjectIdentityId: credential.identity_id,
      eventType: "identity.login.passkey_succeeded", outcome: "success",
      source: "identity-engine", metadata: { authenticatorId: credential.id, sessionId: session.id },
    });
    await client.query("COMMIT");
    return { session: { sessionId: session.id, token: issued.token, expiresAt: session.expires_at.toISOString() } };
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
    throw error;
  } finally { client.release(); }
}

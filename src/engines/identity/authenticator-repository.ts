import { getDatabasePool } from "../../system/database.js";
import { appendAuditEventInTransaction } from "../audit/repository.js";
import {
  createWebAuthnChallenge, hashWebAuthnChallenge, validateNewAuthenticator,
  type AuthenticatorChallengePurpose, type AuthenticatorRecord,
} from "./authenticators.js";

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export interface IssuedAuthenticatorChallenge {
  challengeId: string;
  challenge: string;
  expiresAt: string;
}

export interface ChallengeContext {
  challengeId: string;
  identityId: string | null;
  purpose: AuthenticatorChallengePurpose;
  rpId: string;
  origin: string;
}

export async function issueAuthenticatorChallenge(input: {
  identityId?: string | null;
  purpose: AuthenticatorChallengePurpose;
  rpId: string;
  origin: string;
  challenge?: string;
}): Promise<IssuedAuthenticatorChallenge> {
  if (input.purpose === "registration" && !input.identityId) throw new Error("registration_identity_required");
  const generated = input.challenge ? { challenge: input.challenge, challengeHash: hashWebAuthnChallenge(input.challenge) } : createWebAuthnChallenge();
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
  const result = await getDatabasePool().query<{ id: string; expires_at: Date }>(
    `INSERT INTO rb_authenticator_challenges
      (identity_id, challenge_hash, purpose, rp_id, expected_origin, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, expires_at`,
    [input.identityId ?? null, generated.challengeHash, input.purpose, input.rpId, input.origin, expiresAt],
  );
  const row = result.rows[0];
  if (!row) throw new Error("authenticator_challenge_insert_failed");
  return { challengeId: row.id, challenge: generated.challenge, expiresAt: row.expires_at.toISOString() };
}

/** Atomically consumes a challenge. The raw challenge is never stored in PostgreSQL. */
export async function consumeAuthenticatorChallenge(
  challengeId: string,
  challenge: string,
  purpose: AuthenticatorChallengePurpose,
): Promise<ChallengeContext | null> {
  let challengeHash: string;
  try { challengeHash = hashWebAuthnChallenge(challenge); } catch { return null; }
  const result = await getDatabasePool().query<{
    id: string; identity_id: string | null; purpose: AuthenticatorChallengePurpose;
    rp_id: string; expected_origin: string;
  }>(
    `UPDATE rb_authenticator_challenges
     SET consumed_at = now()
     WHERE id = $1 AND challenge_hash = $2 AND purpose = $3
       AND consumed_at IS NULL AND expires_at > now()
     RETURNING id, identity_id, purpose, rp_id, expected_origin`,
    [challengeId, challengeHash, purpose],
  );
  const row = result.rows[0];
  return row ? { challengeId: row.id, identityId: row.identity_id, purpose: row.purpose,
    rpId: row.rp_id, origin: row.expected_origin } : null;
}

export async function registerVerifiedAuthenticator(
  identityId: string,
  input: unknown,
): Promise<AuthenticatorRecord> {
  const validated = validateNewAuthenticator(input);
  if (!validated.valid) throw new Error(validated.errors.join(","));
  const value = validated.value;
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const active = await client.query<{ id: string; identity_type: string }>(
      "SELECT id, identity_type FROM rb_identities WHERE id = $1 AND status = 'active' FOR SHARE",
      [identityId],
    );
    const identity = active.rows[0];
    if (!identity) throw new Error("identity_not_active_or_not_found");
    if (identity.identity_type !== "human") throw new Error("biometric_authenticator_requires_human_identity");
    const inserted = await client.query<{
      id: string; created_at: Date;
    }>(
      `INSERT INTO rb_authenticators
        (identity_id, credential_id, public_key, sign_count, transports, device_label,
         aaguid, backed_up, backup_eligible, user_verified)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, created_at`,
      [identityId, value.credentialId, Buffer.from(value.publicKey), value.signCount,
       value.transports, value.deviceLabel, value.aaguid, value.backedUp,
       value.backupEligible, value.userVerified],
    );
    const row = inserted.rows[0];
    if (!row) throw new Error("authenticator_insert_failed");
    await appendAuditEventInTransaction(client, {
      subjectIdentityId: identityId, eventType: "identity.authenticator.registered",
      outcome: "success", source: "identity-engine",
      metadata: { authenticatorId: row.id, transports: value.transports,
        backupEligible: value.backupEligible, userVerified: value.userVerified },
    });
    await client.query("COMMIT");
    return {
      id: row.id, identityId, credentialId: value.credentialId,
      deviceLabel: value.deviceLabel, transports: value.transports,
      signCount: value.signCount, backedUp: value.backedUp,
      backupEligible: value.backupEligible, userVerified: value.userVerified,
      status: "active", createdAt: row.created_at.toISOString(),
      lastUsedAt: null, revokedAt: null,
    };
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
    throw error;
  } finally { client.release(); }
}

export async function listIdentityAuthenticators(identityId: string): Promise<AuthenticatorRecord[]> {
  const result = await getDatabasePool().query<{
    id: string; credential_id: string; device_label: string | null; transports: string[];
    sign_count: string; backed_up: boolean; backup_eligible: boolean; user_verified: boolean;
    status: AuthenticatorRecord["status"]; created_at: Date; last_used_at: Date | null; revoked_at: Date | null;
  }>(
    `SELECT id, credential_id, device_label, transports, sign_count, backed_up,
       backup_eligible, user_verified, status, created_at, last_used_at, revoked_at
     FROM rb_authenticators WHERE identity_id = $1 AND status = 'active'
     ORDER BY created_at DESC`, [identityId],
  );
  return result.rows.map((row) => ({
    id: row.id, identityId, credentialId: row.credential_id, deviceLabel: row.device_label,
    transports: row.transports, signCount: Number(row.sign_count), backedUp: row.backed_up,
    backupEligible: row.backup_eligible, userVerified: row.user_verified,
    status: row.status, createdAt: row.created_at.toISOString(),
    lastUsedAt: row.last_used_at?.toISOString() ?? null, revokedAt: row.revoked_at?.toISOString() ?? null,
  }));
}

export async function revokeIdentityAuthenticator(identityId: string, authenticatorId: string): Promise<boolean> {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `UPDATE rb_authenticators SET status = 'revoked', revoked_at = now()
       WHERE id = $1 AND identity_id = $2 AND status = 'active' RETURNING id`,
      [authenticatorId, identityId],
    );
    if ((result.rowCount ?? 0) === 1) {
      await appendAuditEventInTransaction(client, {
        subjectIdentityId: identityId, eventType: "identity.authenticator.revoked",
        outcome: "success", source: "identity-engine", metadata: { authenticatorId },
      });
    }
    await client.query("COMMIT");
    return result.rowCount === 1;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
    throw error;
  } finally { client.release(); }
}

/**
 * Persists a verified assertion's counter and use metadata.
 * Returns false when the credential is no longer active or the counter indicates a possible clone.
 */
export async function recordVerifiedAuthenticatorUse(input: {
  authenticatorId: string;
  identityId: string;
  newSignCount: number;
  backedUp: boolean;
}): Promise<boolean> {
  if (!Number.isSafeInteger(input.newSignCount) || input.newSignCount < 0) {
    throw new Error("authenticator_sign_count_invalid");
  }
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const selected = await client.query<{ sign_count: string }>(
      `SELECT sign_count FROM rb_authenticators
       WHERE id = $1 AND identity_id = $2 AND status = 'active'
       FOR UPDATE`, [input.authenticatorId, input.identityId],
    );
    const current = selected.rows[0];
    if (!current) {
      await client.query("ROLLBACK");
      return false;
    }
    const previousCount = Number(current.sign_count);
    const counterAnomaly = previousCount > 0 && input.newSignCount <= previousCount;
    if (counterAnomaly) {
      await client.query(
        `UPDATE rb_authenticators SET status = 'compromised', revoked_at = now()
         WHERE id = $1`, [input.authenticatorId],
      );
      await appendAuditEventInTransaction(client, {
        subjectIdentityId: input.identityId, eventType: "identity.authenticator.counter_anomaly",
        outcome: "denied", source: "identity-engine",
        metadata: { authenticatorId: input.authenticatorId, previousCount, receivedCount: input.newSignCount },
      });
      await client.query("COMMIT");
      return false;
    }
    await client.query(
      `UPDATE rb_authenticators
       SET sign_count = $2, backed_up = $3, last_used_at = now()
       WHERE id = $1`, [input.authenticatorId, input.newSignCount, input.backedUp],
    );
    await appendAuditEventInTransaction(client, {
      subjectIdentityId: input.identityId, eventType: "identity.authenticator.used",
      outcome: "success", source: "identity-engine",
      metadata: { authenticatorId: input.authenticatorId, backedUp: input.backedUp },
    });
    await client.query("COMMIT");
    return true;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
    throw error;
  } finally { client.release(); }
}

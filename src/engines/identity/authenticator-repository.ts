import { getDatabasePool } from "../../system/database.js";
import { appendAuditEventInTransaction } from "../audit/repository.js";
import {
  createWebAuthnChallenge, validateNewAuthenticator,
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
}): Promise<IssuedAuthenticatorChallenge> {
  if (input.purpose === "registration" && !input.identityId) throw new Error("registration_identity_required");
  const issued = createWebAuthnChallenge();
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
  const result = await getDatabasePool().query<{ id: string; expires_at: Date }>(
    `INSERT INTO rb_authenticator_challenges
      (identity_id, challenge_hash, purpose, rp_id, expected_origin, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, expires_at`,
    [input.identityId ?? null, issued.challengeHash, input.purpose, input.rpId, input.origin, expiresAt],
  );
  const row = result.rows[0];
  if (!row) throw new Error("authenticator_challenge_insert_failed");
  return { challengeId: row.id, challenge: issued.challenge, expiresAt: row.expires_at.toISOString() };
}

/** Atomically consumes a challenge. The raw challenge is never stored in PostgreSQL. */
export async function consumeAuthenticatorChallenge(
  challengeId: string,
  challenge: string,
  purpose: AuthenticatorChallengePurpose,
): Promise<ChallengeContext | null> {
  const { hashWebAuthnChallenge } = await import("./authenticators.js");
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

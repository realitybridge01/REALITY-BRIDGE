import { createHash } from "node:crypto";
import { getDatabasePool } from "../../system/database.js";
import { appendAuditEvent, appendAuditEventInTransaction } from "../audit/repository.js";
import { verifyPassword } from "./credentials.js";
import { issueSessionToken } from "./sessions.js";
import type { CreatedSession } from "./session-repository.js";

const IDENTIFIER_MAX_LENGTH = 254;
const PASSWORD_MAX_LENGTH = 256;
const LOGIN_WINDOW_MINUTES = 15;
const LOGIN_MAX_ATTEMPTS = 10;
const LOGIN_BLOCK_MINUTES = 15;

export interface AuthenticationInput {
  identifier: string;
  password: string;
  deviceLabel?: string | null;
  requestId?: string | null;
}

export type AuthenticationResult =
  | { authenticated: true; identityId: string; handle: string; displayName: string; session: CreatedSession }
  | { authenticated: false };

export function normalizeLoginIdentifier(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized || normalized.length > IDENTIFIER_MAX_LENGTH || /\\s/.test(normalized)) return null;
  return normalized;
}


async function consumeLoginAttempt(identifier: string, clientAddress: string): Promise<boolean> {
  const bucketHash = createHash("sha256")
    .update(`${identifier}\\0${clientAddress}`, "utf8")
    .digest("hex");
  const result = await getDatabasePool().query<{ attempts: number }>(
    `INSERT INTO rb_auth_rate_limits
       (bucket_hash, window_started_at, attempts, blocked_until, updated_at)
     VALUES ($1, now(), 1, NULL, now())
     ON CONFLICT (bucket_hash) DO UPDATE SET
       window_started_at = CASE
         WHEN rb_auth_rate_limits.window_started_at <= now() - ($2 * interval '1 minute')
         THEN now() ELSE rb_auth_rate_limits.window_started_at END,
       attempts = CASE
         WHEN rb_auth_rate_limits.window_started_at <= now() - ($2 * interval '1 minute')
         THEN 1 ELSE rb_auth_rate_limits.attempts + 1 END,
       blocked_until = CASE
         WHEN rb_auth_rate_limits.window_started_at <= now() - ($2 * interval '1 minute')
         THEN NULL
         WHEN rb_auth_rate_limits.attempts + 1 > $3
         THEN now() + ($4 * interval '1 minute')
         ELSE rb_auth_rate_limits.blocked_until END,
       updated_at = now()
     WHERE rb_auth_rate_limits.blocked_until IS NULL
        OR rb_auth_rate_limits.blocked_until <= now()
        OR rb_auth_rate_limits.window_started_at <= now() - ($2 * interval '1 minute')
     RETURNING attempts`,
    [bucketHash, LOGIN_WINDOW_MINUTES, LOGIN_MAX_ATTEMPTS, LOGIN_BLOCK_MINUTES],
  );
  return result.rows.length === 1 && result.rows[0].attempts <= LOGIN_MAX_ATTEMPTS;
}
\nasync function recordFailure(requestId?: string | null): Promise<void> {
  await appendAuditEvent({
    eventType: "identity.login.failed",
    outcome: "failure",
    source: "identity-engine",
    requestId: requestId ?? null,
    metadata: { reason: "invalid_credentials" },
  });
}

/**
 * Returns the same public failure for unknown identifiers, wrong passwords,
 * and inactive identities. The identifier and password are never written to audit.
 */
export async function authenticateIdentity(input: AuthenticationInput): Promise<AuthenticationResult> {
  const identifier = normalizeLoginIdentifier(input.identifier);
  if (!identifier || typeof input.password !== "string" ||
      input.password.length < 1 || input.password.length > PASSWORD_MAX_LENGTH) {
    await recordFailure(input.requestId);
    return { authenticated: false };
  }

  if (!await consumeLoginAttempt(identifier, input.clientAddress ?? "unknown")) {\n    await recordFailure(input.requestId);\n    return { authenticated: false };\n  }\n\n  const found = await getDatabasePool().query<{
    id: string;
    status: string;
    handle: string;
    display_name: string;
    password_hash: string | null;
  }>(
    `SELECT i.id, i.status, p.handle, p.display_name, c.password_hash
     FROM rb_identities i
     JOIN rb_identity_profiles p ON p.identity_id = i.id
     LEFT JOIN rb_identity_credentials c ON c.identity_id = i.id
     WHERE lower(p.handle) = $1 OR lower(p.email) = $1
     LIMIT 1`,
    [identifier],
  );
  const row = found.rows[0];
  const passwordValid = row?.password_hash
    ? await verifyPassword(input.password, row.password_hash)
    : false;

  if (!row || row.status !== "active" || !passwordValid) {
    await recordFailure(input.requestId);
    return { authenticated: false };
  }

  const issued = issueSessionToken();
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const active = await client.query<{ id: string }>(
      "SELECT id FROM rb_identities WHERE id = $1 AND status = 'active' FOR SHARE",
      [row.id],
    );
    if (!active.rows[0]) {
      await client.query("ROLLBACK");
      await recordFailure(input.requestId);
      return { authenticated: false };
    }

    const inserted = await client.query<{ id: string; expires_at: Date }>(
      `INSERT INTO rb_identity_sessions (identity_id, token_hash, expires_at, device_label)
       VALUES ($1, $2, $3, $4)
       RETURNING id, expires_at`,
      [row.id, issued.tokenHash, issued.expiresAt,
       typeof input.deviceLabel === "string" ? input.deviceLabel.slice(0, 120) : null],
    );
    const session = inserted.rows[0];
    if (!session) throw new Error("authentication_session_insert_failed");

    await appendAuditEventInTransaction(client, {
      subjectIdentityId: row.id,
      eventType: "identity.login.succeeded",
      outcome: "success",
      source: "identity-engine",
      requestId: input.requestId ?? null,
      metadata: { sessionId: session.id },
    });
    await client.query("COMMIT");
    return {
      authenticated: true,
      identityId: row.id,
      handle: row.handle,
      displayName: row.display_name,
      session: { sessionId: session.id, token: issued.token, expiresAt: session.expires_at.toISOString() },
    };
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
    throw error;
  } finally {
    client.release();
  }
}

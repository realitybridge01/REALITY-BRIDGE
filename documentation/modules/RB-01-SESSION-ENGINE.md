# RB-01.2 — Session Engine

## Purpose
RB-01.2 manages revocable authenticated sessions for an existing identity. It does not create identities, verify passwords, or decide authorization.

## V1 design
- Generate 256-bit opaque bearer tokens using Node.js cryptographic randomness.
- Persist only the SHA-256 digest; return the raw token only once at issuance.
- Enforce a 30-day absolute expiry.
- Require the associated identity to be active when creating or resolving a session.
- Support lookup, per-session revocation, and revocation of all sessions for an identity.
- Store an optional bounded device label for session inventory.

## Security boundaries
- Never log, persist, or return a raw session token after issuance.
- Session tokens are bearer secrets; clients must transmit them only over TLS.
- The token digest is not an authorization grant. Every protected operation must still pass RB-01.3 authorization.
- Identity suspension or closure immediately makes sessions unusable because session lookup joins the current identity status.
- Password changes, credential compromise, and administrative security events should revoke all sessions.
- No public login, cookie, CSRF, refresh-token, or HTTP middleware endpoint is exposed in this phase.

## Database
Migration: `infrastructure/database/migrations/003_identity_sessions.sql`.
Expired and revoked rows can be purged by a later retention job; no background scheduler is introduced here.

## Acceptance checks
- Tokens are cryptographically random and 256-bit.
- Only SHA-256 digests are stored.
- Malformed tokens are rejected before database access.
- Expiry and revocation are enforced by repository queries.
- Session creation is restricted to active identities.

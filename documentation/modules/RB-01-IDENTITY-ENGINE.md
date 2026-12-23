# RB-01 — Identity Engine

Status: repository and schema baseline; database-backed operations implemented, API exposure deferred.

## Purpose

Provide a stable, globally unique identity record for every REALITY BRIDGE participant. The engine distinguishes human identities from artificial identities without assuming either identity type is an avatar.

## Scope

- Create and retrieve identity records through an internal TypeScript repository.
- Classify identities as `human` or `artificial`.
- Track lifecycle state: `pending`, `active`, `suspended`, or `closed`.
- Store a public handle and display name.
- Keep profile metadata separate from authentication credentials.
- Enforce uniqueness and basic input constraints in PostgreSQL.

## Domain invariants

1. Every identity has a UUID primary key.
2. Identity type is immutable after creation.
3. Handles are unique without regard to case.
4. Email uniqueness is case-insensitive when an email is present.
5. A suspended or closed identity cannot be treated as active by downstream modules.
6. Public profile data must not contain credentials, secrets, or private authentication material.
7. Human and artificial identities use the same core identity contract; type-specific capabilities are granted by separate policy.

## Persistence operations

Implemented in `src/engines/identity/repository.ts`:
- `createIdentity`: transactionally inserts identity and profile.
- `findIdentityById`: retrieves by UUID.
- `findIdentityByHandle`: case-insensitive handle lookup.
- `updateIdentityStatus`: compare-and-set update requiring the expected current status.

All SQL values are parameterized. Multi-table creation and status changes use database transactions. Unique indexes are the final concurrency-safe enforcement for handle and email uniqueness.

## API direction

Planned endpoints (not yet implemented):
- `POST /v1/identities`
- `GET /v1/identities/{identityId}`
- `GET /v1/identities/handle/{handle}`

These endpoints remain deferred until authentication, authorization, rate limiting, and audit recording exist. Do not expose unrestricted identity provisioning publicly.

## Security requirements

- Never store plaintext passwords or API keys in identity tables.
- Do not return internal metadata by default.
- Apply authorization checks before returning private contact fields.
- Record privileged lifecycle changes in the audit subsystem.
- Do not allow an identity to grant itself permissions or change its own type.
- Keep PostgreSQL bound to localhost in development.

## Acceptance criteria

- Migration applies cleanly to PostgreSQL.
- TypeScript builds without errors.
- Repository integration tests pass against a disposable PostgreSQL database.
- Duplicate handles/emails fail through database uniqueness constraints.
- No authentication or production-readiness claim is made until credential, session, authorization, and audit flows are implemented and tested.

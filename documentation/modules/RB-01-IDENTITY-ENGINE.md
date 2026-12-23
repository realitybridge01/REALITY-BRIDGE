# RB-01 — Identity Engine

Status: foundation specification and database baseline.

## Purpose

Provide a stable, globally unique identity record for every REALITY BRIDGE participant. The engine distinguishes human identities from artificial identities without assuming that either identity type is an avatar.

## Scope of this milestone

- Create and retrieve identity records.
- Classify identities as `human` or `artificial`.
- Track lifecycle state: `pending`, `active`, `suspended`, or `closed`.
- Store a public handle and display name.
- Keep profile metadata separate from authentication credentials.
- Enforce uniqueness and basic input constraints in PostgreSQL.

## Explicitly out of scope

- Password storage and password reset.
- OAuth/OIDC providers and MFA.
- Session/token issuance.
- Identity verification or legal-identity claims.
- Avatar creation, social graph, billing, and AI autonomy.

These belong to later milestones and must not be implied by the presence of an identity record.

## Domain invariants

1. Every identity has a UUID primary key.
2. Identity type is immutable after creation.
3. Handles are unique without regard to case.
4. Email uniqueness is case-insensitive when an email is present.
5. A suspended or closed identity cannot be treated as active by downstream modules.
6. Public profile data must not contain credentials, secrets, or private authentication material.
7. Human and artificial identities use the same core identity contract; type-specific capabilities are granted by separate policy, never inferred from a display name.

## Data model

The initial migration creates `rb_identities` and `rb_identity_profiles`. The first table owns identity type and lifecycle state. The profile table owns display name, handle, optional contact fields, and non-secret JSON metadata.

## API direction

Planned endpoints (not yet implemented):
- `POST /v1/identities`
- `GET /v1/identities/{identityId}`
- `GET /v1/identities/handle/{handle}`

Creation must be authenticated or protected by a controlled provisioning path before public deployment. Never expose an unrestricted public identity-creation endpoint.

## Security requirements

- Use parameterized SQL exclusively.
- Do not store plaintext passwords or API keys in these tables.
- Do not return internal metadata by default.
- Apply authorization checks before returning private contact fields.
- Record privileged lifecycle changes in the future audit subsystem.
- Do not allow an identity to grant itself permissions or change its own type.

## Acceptance criteria

- Migration applies cleanly to PostgreSQL.
- PostgreSQL enforces UUID, type, status, handle, and email constraints.
- TypeScript validation rejects malformed identity input.
- Tests cover valid input and invalid type, status, handle, and email.
- No authentication or production readiness claim is made until credential, session, authorization, and audit flows are implemented and tested.

# RB-02 — Avatar Engine

Status: domain persistence, authenticated owner-scoped API, human canonical-avatar constraint, optimistic profile updates and revision history implemented. Runtime verification and renderer/world integration remain pending.

## Purpose
An identity is the principal; an avatar is an embodiment owned by that principal. A human or artificial identity may own multiple avatars, with at most one non-archived default avatar.

## Domain
- Kinds: humanoid, creature, abstract and custom.
- Rig classes: humanoid, quadruped, none and custom. These are renderer-neutral classifications, not skeleton implementations.
- Lifecycle: draft → active → archived.
- Visibility: private, unlisted or public.
- Appearance: JSON object for semantic appearance parameters; executable content is forbidden.
- Asset manifest: logical asset references only. Binary meshes, textures, animations and audio require a later asset ingestion/storage pipeline.

## Persistence and operations
Migration 007 creates rb_avatars with restrictive identity ownership, owner-scoped key uniqueness, JSON object checks, lifecycle constraints, a partial unique index for one default avatar and a public discovery index.

Implemented repository operations: validate input; create for an active identity; find by ID; list by owner; select default; activate a draft; archive an avatar. Creation, default selection and lifecycle changes append audit events in the same database transaction.

Repository methods are persistence primitives, not authorization boundaries. A future application/API layer must derive actor identity from a validated session and enforce ownership or explicit permissions. Never trust actor IDs from request bodies.

## Application/API layer
The authenticated API derives the owner and actor exclusively from the active bearer session:
- POST /v1/avatars — create an avatar owned by the current identity.
- GET /v1/avatars — list the current identity's avatars.
- PATCH /v1/avatars/:id — update profile fields with mandatory expectedVersion.
- GET /v1/avatars/:id/revisions — retrieve up to 100 prior profile revisions.
- POST /v1/avatars/:id/default — select the default embodiment.
- POST /v1/avatars/:id/activate — activate a draft.
- DELETE /v1/avatars/:id — archive an embodiment.

Human identity constraint: migration 012 installs a database trigger preventing more than one non-archived avatar for a human identity. Artificial identities retain the multi-avatar capability. The constraint is enforced in PostgreSQL, not merely in the API. Existing duplicate human avatars, if any, are not silently deleted or merged; they require an explicit reconciliation before the migration is applied.

Profile updates use optimistic concurrency through expectedVersion. The previous profile snapshot is written to rb_avatar_revisions in the same transaction as the update and audit event. Asset manifests remain logical references, not uploaded binary assets.

## Deferred
Avatar editor, renderer adapters (Unreal/Three.js), rig/skeleton formats, asset upload/scanning/CDN, animation pipeline, marketplace, cosmetics, ownership transfer, cross-platform compatibility, public asset moderation and RB-03 world instantiation.

## Acceptance criteria
1. Every avatar has an active identity owner at creation.
2. Avatar keys are unique per owner.
3. Only one non-archived default avatar can exist per identity.
4. Archived avatars cannot be selected as default.
5. Mutations and audit events commit atomically.
6. Binary asset storage is not implied by JSON manifests.
7. Public APIs must enforce session-derived authorization before exposure.

## Next milestone
Start RB-03 World Engine as a complete persistent-world vertical slice and define the runtime contract that instantiates the canonical avatar into a world.
# RB-02 — Avatar Engine

Status: initial domain and persistence foundation implemented; API integration and runtime verification pending.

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

## Deferred
Avatar editor, renderer adapters (Unreal/Three.js), rig/skeleton formats, asset upload/scanning/CDN, animation pipeline, marketplace, cosmetics, ownership transfer, cross-platform compatibility and moderation of public assets.

## Acceptance criteria
1. Every avatar has an active identity owner at creation.
2. Avatar keys are unique per owner.
3. Only one non-archived default avatar can exist per identity.
4. Archived avatars cannot be selected as default.
5. Mutations and audit events commit atomically.
6. Binary asset storage is not implied by JSON manifests.
7. Public APIs must enforce session-derived authorization before exposure.

## Next milestone
Build the Avatar Application/API layer with session-derived actor context, owner-scoped operations, optimistic version checks and a renderer-neutral avatar descriptor. Then integrate RB-02 with RB-03 World Engine so avatars can be instantiated in persistent worlds.
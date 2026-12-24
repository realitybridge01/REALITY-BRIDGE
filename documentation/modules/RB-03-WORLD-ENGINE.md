# RB-03 — World Engine

## Purpose
Own the persistent logical world, its spatial hierarchy, runtime instances and identity presence independently of renderer clients. A world is durable domain state; an instance is a runtime shard/session serving a portion of that world.

## Implemented foundation
- World catalog with ownership, lifecycle, visibility, coordinate system and JSON configuration.
- Region hierarchy supporting continent, country, territory, region, zone, cell, district and landmark.
- Runtime instances with capacity and population accounting.
- Identity memberships bound to an active owned avatar.
- Enter/leave transactions update population, append world state events and write the global audit chain atomically.
- Owner-scoped world creation and lifecycle transitions with optimistic version checks.
- Public discovery of published worlds.
- Proximity-validated virtual avatar emotes (`wave`, `greet`, `dance`, `cheer`) persisted as append-only world state events and delivered to same-instance SSE participants.

## API
- POST /v1/worlds — create a draft world for the authenticated identity.
- GET /v1/worlds — discover published public worlds and the caller's own published worlds.
- GET /v1/worlds/:id — read an accessible world.
- POST /v1/worlds/:id/publish — publish a draft or return a world from maintenance.
- POST /v1/worlds/:id/maintenance — place a published world in maintenance.
- POST /v1/worlds/:id/instances — create a runtime instance (owner only).
- POST /v1/worlds/:id/enter — enter a running instance using the caller's active canonical avatar.
- POST /v1/worlds/:id/leave — leave the world.
- GET /v1/worlds/:id/presence — read current public presence or private owner presence.
- POST /v1/worlds/:id/emote — emit a virtual gesture toward another avatar in the same running instance; the server enforces active avatar membership, virtual presence, non-self targeting and a 3.5 m interaction radius.

All endpoints derive the acting identity from the active bearer session. World creation, publishing, maintenance, instance creation, entry and exit are wired to the domain repository. Instance creation is owner-scoped; entry requires an active avatar owned by the entering identity.

## Consistency invariants
- One active membership per identity and world.
- A membership must bind an active avatar owned by that identity.
- Instance population is changed in the same transaction as membership entry/exit.
- Entry requires a published world and running instance with capacity.
- World lifecycle updates use expectedVersion.
- Domain events and audit events are committed with membership transitions.
- Emotes are persisted and audited transactionally; the server, not the browser, validates target membership and interaction distance.
- Emotes are expressive virtual gestures only. They do not simulate physical contact or grant permission for contact.

## Spatial contract
World-local coordinates use meters by default. WGS84 worlds must declare a spatial configuration and must not mix geographic coordinates with local simulation coordinates. Region boundaries are renderer-neutral JSON objects in this foundation; spatial validation and PostGIS geometry are a later spatial-engine integration.

## Explicitly deferred
Full physics and deterministic simulation, PostGIS geometry enforcement, world streaming/interest management, NPC/AI life, asset streaming, renderer adapters, moderation and cross-region orchestration.

## Verification status
Source and migration are committed. Runtime build, automated tests, database migration execution and concurrent load tests have not yet been run.

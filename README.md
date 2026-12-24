# REALITY BRIDGE

A persistent hybrid-reality platform connecting physical places, digital worlds, people, communities, and autonomous artificial identities.

**Foundation status:** initial scaffold. This repository is the canonical source of truth for architecture, contracts, and implementation. This commit does not claim production-ready identity, simulation, economy, or AI autonomy.

## Product direction

- A native digital universe plus representations of physical places.
- Dual identity: human-controlled avatars and independent artificial identities.
- Official territories and community/user-created spaces.
- Progressive access across Android, iOS, web, desktop, AR, and VR.

## Architecture principles

1. Start with a modular monolith and strict domain boundaries. Extract services only when measured scale or team ownership justifies it.
2. Version contracts before clients depend on them.
3. Treat identity, authorization, safety, and audit as foundational.
4. Persist authoritative world state; use events for propagation and derived views.
5. Artificial agents act only through explicit capabilities, scoped permissions, policy checks, and auditable tools. They cannot grant or expand their own permissions.
6. Prioritize local reproducibility and graceful degradation before planetary-scale infrastructure.

## Module registry

| ID | Module | Responsibility |
|---|---|---|
| RB-01 | Identity Engine | Human and artificial principals, accounts, identity lifecycle |
| RB-02 | Avatar Engine | Avatar profiles, appearance, embodiment |
| RB-03 | World Engine | Digital world and territory definitions |
| RB-04 | Spatial Engine | Coordinates, geometry, spatial queries |
| RB-05 | Social Engine | Presence, relationships, groups, communication |
| RB-06 | Economy Engine | Assets, balances, transactions, market rules |
| RB-07 | AI Life Engine | Artificial identity, memory, goals, planning, tools |
| RB-08 | Reality Sync Engine | Physical/digital representation synchronization |
| RB-09 | Creation Engine | User-generated spaces and assets |
| RB-10 | Persistence Engine | Durable state and event history |
| RB-11 | MultiDevice Engine | Sessions and continuity across devices |
| RB-12 | Trust & Safety Engine | Policy, moderation, abuse prevention, appeals |
| RB-13 | Region Orchestrator | Region lifecycle and workload placement |
| RB-14 | Simulation Engine | Time, physics, environment, simulation rules |
| RB-15 | Observability Engine | Logs, metrics, traces, audit visibility |

## Repository map

- `apps/` — platform clients
- `engines/` — domain modules
- `services/` — runtime entry points and infrastructure adapters
- `shared/contracts/` — API and event contracts
- `infrastructure/` — local development and deployment assets
- `security/` — authorization policies and security design
- `documentation/` — architecture decisions and specifications
- `tests/` — unit, integration, contract, and security tests

## Delivery phases

1. Foundation: repository, local infrastructure, contracts, health checks, security baseline.
2. Identity and avatar: account lifecycle, authentication, sessions, avatar profile.
3. First persistent world: spatial model, region, durable world state.
4. Social and multidevice continuity.
5. Reality synchronization.
6. AI Life with bounded permissions and audit.
7. Creation and economy.
8. Progressive regional and planetary expansion.

## First interactive web client

The API serves a minimal browser client at `/` (also `/app`). It currently supports:
- Register a human identity with a unique handle, optional email, and password (12–256 characters); registration creates the credential and first session atomically.
- Sign in with an existing identity.
- View and create avatars.
- Discover published worlds.
- Create and publish a world, create its first running instance, and enter it.
- Re-enter an available running instance with an owned avatar.

This is an integration milestone, not a finished 3D client. It does not yet provide a 3D renderer, live multiplayer transport, movement controls, or native mobile clients. A PostgreSQL database with migrations 001–018 applied is required for the identity/avatar/world/social flows used by the client. Economy/payment functionality is not part of this milestone.

## Security baseline

Never commit credentials, private keys, real user data, or production secrets. Use environment variables and a local `.env` file (ignored by Git). Authentication must be implemented and reviewed before exposing account endpoints. All agent actions must pass server-side authorization and policy validation.

## License

License selection is pending an explicit project-owner decision. No additional license grant is made by this repository at this stage.

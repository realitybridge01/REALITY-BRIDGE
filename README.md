# REALITY BRIDGE

A persistent hybrid-reality platform connecting physical places, digital worlds, people, communities, and autonomous artificial identities.

**Foundation status:** functional development prototype. The repository contains working implementation slices for identity/authentication, avatars, world creation and instances, spatial presence, a browser-based procedural 3D renderer, and server-sent presence/contact events. This is not a production-readiness claim: builds, automated test suites, database migration state, load behavior, and field safety still require explicit verification. The canonical implementation and architecture source is this repository.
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

The API serves a browser client at `/` and `/app`. The current source includes:
- Human registration and password authentication, with session creation and recovery flows.
- Avatar creation, activation, profiles, and avatar presentation features.
- World discovery, world creation/publication, instance creation, entry, and exit.
- A procedural browser 3D renderer loaded from `/world-3d.js`.
- Keyboard and touch movement controls for remote virtual presence.
- Server-sent events for presence, contact reactions, and body-state updates.
- Server-authoritative spatial movement, collision resolution, and bounded body-state transitions.

**Actual limitations:** this is an early interactive 3D prototype, not a finished metaverse client. The avatar body is still rendered with procedural geometry and kinematic pose targets; it is not a production skeletal animation/asset pipeline or a full rigid-body physics simulation. There are no native Android/iOS application targets, AR/VR clients, planetary-scale region orchestration, or validated large-scale multiplayer operations in this milestone.

The current runtime targets Node.js `>=22` and PostgreSQL and is developed natively without requiring Docker. Redis and NATS remain architectural integration targets, not dependencies declared by the current package manifest.

The README's earlier migration range (001–018) describes the initial identity/avatar/world/social flows only. Spatial and mobility capabilities add later migrations. In particular, RB-04.27+ persistent hand/foot support anchors require migration `028_spatial_hand_support_anchors.sql` to be applied after the earlier migration chain. Migration files are not automatically applied by the application; verify the actual target database migration state before enabling the corresponding code.
## Security baseline

Never commit credentials, private keys, real user data, or production secrets. Use environment variables and a local `.env` file (ignored by Git). Identity and authentication flows exist in the current implementation, but their production exposure still requires security review, migration verification, rate-limit review, and operational monitoring. All artificial-agent actions must pass server-side authorization and policy validation; agents cannot grant or expand their own permissions. Physical-presence safeguards are defensive controls, not a guarantee of pedestrian safety or proof of location.

## License

License selection is pending an explicit project-owner decision. No additional license grant is made by this repository at this stage.

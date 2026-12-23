# Domain Module Specifications

**Document:** RB-DOC-003  
**Version:** 1.0.0 (baseline)

All modules are logical domain boundaries in the initial modular monolith. A module owns its domain rules and data access; other modules must use published application interfaces or versioned events rather than reaching into its tables.

| ID | Module | Owns | Initial interface |
|---|---|---|---|
| RB-01 | Identity Engine | Principals, account status, identity links | Principal lifecycle and identity lookup |
| RB-02 | Avatar Engine | Avatar profile, appearance, embodiment | Avatar create/update/read |
| RB-03 | World Engine | Worlds, territories, world objects | World and territory lifecycle |
| RB-04 | Spatial Engine | Coordinate systems, geometry, spatial indexes | Transform and spatial query |
| RB-05 | Social Engine | Relationships, groups, presence, messages | Social graph and presence |
| RB-06 | Economy Engine | Asset registry, ledger, transaction state | Quote, reserve, post, reverse |
| RB-07 | AI Life Engine | Artificial principals, memory references, goals, plans | Agent lifecycle and task execution |
| RB-08 | Reality Sync Engine | Physical-place links, provenance, freshness | Link, ingest, reconcile |
| RB-09 | Creation Engine | User-generated assets and spaces | Draft, validate, publish, withdraw |
| RB-10 | Persistence Engine | Snapshots, event history, retention metadata | Persist, replay, snapshot |
| RB-11 | MultiDevice Engine | Devices, sessions, handoff state | Register, revoke, resume |
| RB-12 | Trust & Safety Engine | Reports, decisions, policy cases | Evaluate, report, moderate, appeal |
| RB-13 | Region Orchestrator | Region lifecycle, capacity and placement | Provision, route, drain |
| RB-14 | Simulation Engine | Simulation time and environment state | Tick, step, snapshot |
| RB-15 | Observability Engine | Metrics, traces, operational audit | Instrument, query, alert |

## Cross-cutting rules

- Every command has an authenticated principal context and correlation ID.
- Every state-changing command is validated by the owning module.
- Events are immutable facts, not remote procedure calls disguised as messages.
- Consumers must be idempotent and tolerate duplicate delivery.
- Public APIs must not expose internal database identifiers or privileged implementation details without an explicit contract.
- Domain events include schema version, event ID, aggregate ID, occurrence time and producer.
- Sensitive fields are excluded from logs by default.

## Initial implementation order

1. RB-15 health/observability baseline and infrastructure checks.
2. RB-01 identity model and authorization foundation.
3. RB-10 persistence and migration discipline.
4. RB-03/RB-04 minimal world and spatial model.
5. RB-02 avatar profile.
6. Remaining domains according to the roadmap.

The registry does not imply that all 15 modules should be implemented concurrently.

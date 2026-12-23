# System Requirements

**Document:** RB-DOC-002  
**Version:** 1.0.0 (baseline)

## Product requirements

- **PR-001:** Support human and artificial principals as distinct identity types.
- **PR-002:** Allow a human principal to control one or more avatars.
- **PR-003:** Represent digital-native territories and linked physical places.
- **PR-004:** Support official and community-created spaces with explicit governance.
- **PR-005:** Preserve user identity and session continuity across supported devices.
- **PR-006:** Provide social presence and communication primitives.
- **PR-007:** Support artificial identities with bounded capabilities, goals, memory and auditable actions.
- **PR-008:** Provide provenance and freshness metadata for physical-world data.
- **PR-009:** Support user-generated content with moderation and ownership rules.
- **PR-010:** Provide platform observability and administrative audit.

## Foundation acceptance requirements

- **FR-001:** A clean checkout can start local infrastructure using Docker Compose.
- **FR-002:** PostgreSQL/PostGIS, Redis and NATS expose health checks.
- **FR-003:** Local configuration is documented and secrets are excluded from Git.
- **FR-004:** Module boundaries and initial contracts are documented.
- **FR-005:** No public account-registration or agent-action endpoint is exposed before authentication and authorization are implemented.
- **FR-006:** Automated tests can run without production credentials.
- **FR-007:** A developer can identify service health and diagnose startup failures from documented commands.

## Non-functional requirements

- **NFR-001 Security:** least privilege, server-side authorization and secret hygiene.
- **NFR-002 Reliability:** explicit health checks and deterministic local startup.
- **NFR-003 Maintainability:** modular boundaries, documented contracts and migration discipline.
- **NFR-004 Portability:** containerized local dependencies and provider-neutral adapters where practical.
- **NFR-005 Observability:** structured logs and health endpoints for runtime components.
- **NFR-006 Accessibility:** client experiences must plan for keyboard, screen-reader and reduced-motion support.
- **NFR-007 Privacy:** collect only necessary personal data and define retention/deletion policy before production.
- **NFR-008 Performance:** define measurable latency, concurrency and region-size targets before performance claims.

## Explicit exclusions from Foundation

The Foundation milestone does not deliver a production metaverse, full planetary simulation, payment system, autonomous self-modifying agents, real-time 3D client, production identity provider or physical-world sensor network.

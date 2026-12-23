# ADR-001: Start with a Modular Monolith

- **Status:** Accepted for Foundation
- **Date:** 2026-12-23
- **Decision owners:** REALITY BRIDGE project maintainers

## Context

The platform has many domains and an ambitious long-term scale target, but no validated traffic profile, operating team size, availability objectives or production workload yet. Starting with distributed microservices would add deployment, observability, networking and data-consistency costs before those costs are justified.

## Decision

Implement domain modules inside a modular monolith first. Keep explicit ownership boundaries, module interfaces, independent tests and versioned event contracts. Run PostgreSQL/PostGIS, Redis and NATS as supporting infrastructure where needed.

## Consequences

**Positive:** lower initial operational complexity, easier local development, simpler transactions, faster architecture validation and fewer infrastructure costs.

**Trade-offs:** module discipline is mandatory; shared runtime failures can affect multiple domains; independent scaling is limited until extraction.

## Revisit when

A measured bottleneck, independent availability requirement, distinct security boundary, separate release ownership or independently scaling workload demonstrates that extraction is beneficial. Any extraction requires an ADR, data ownership plan, contract compatibility plan and operational readiness review.

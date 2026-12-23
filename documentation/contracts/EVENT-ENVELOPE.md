# Event Envelope Contract

**Document:** RB-DOC-004 (event baseline)  
**Version:** 1.0.0

All asynchronous domain events use a common envelope. The envelope is a contract, not a commitment to a specific broker.

```json
{
  "event_id": "UUID",
  "event_type": "identity.principal.created",
  "schema_version": "1.0.0",
  "producer": "identity-engine",
  "aggregate_type": "principal",
  "aggregate_id": "UUID",
  "occurred_at": "2026-12-23T00:00:00Z",
  "correlation_id": "UUID",
  "causation_id": null,
  "data": {}
}
```

## Rules

- `event_id` is globally unique and stable across redelivery.
- `event_type` uses a namespaced, lowercase identifier.
- `schema_version` follows semantic versioning.
- `occurred_at` is UTC RFC 3339.
- `correlation_id` links work across modules; `causation_id` identifies the triggering event or command when known.
- `data` contains only fields defined by the event's versioned schema.
- Consumers deduplicate by `event_id` and process idempotently.
- Events must not contain credentials, access tokens, secrets or unnecessary personal data.
- Breaking changes require a new major schema version or a new event type and a documented migration plan.

## Delivery semantics

Assume at-least-once delivery. Do not claim exactly-once processing. A consumer must commit its business effect and deduplication marker atomically within its own persistence boundary where possible.

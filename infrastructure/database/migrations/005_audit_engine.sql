CREATE TABLE IF NOT EXISTS rb_audit_events (
  sequence BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  occurred_at TIMESTAMPTZ NOT NULL,
  actor_identity_id UUID REFERENCES rb_identities(id) ON DELETE RESTRICT,
  subject_identity_id UUID REFERENCES rb_identities(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (event_type ~ '^[a-z][a-z0-9_.:-]{2,127}$'),
  outcome TEXT NOT NULL CHECK (outcome IN ('success', 'failure', 'denied')),
  request_id TEXT CHECK (request_id IS NULL OR length(request_id) <= 128),
  source TEXT NOT NULL CHECK (source ~ '^[a-z][a-z0-9_.-]{1,63}$'),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  previous_hash CHAR(64),
  event_hash CHAR(64) NOT NULL CHECK (event_hash ~ '^[0-9a-f]{64}$'),
  CHECK (previous_hash IS NULL OR previous_hash ~ '^[0-9a-f]{64}$')
);

CREATE INDEX IF NOT EXISTS rb_audit_events_occurred_idx
  ON rb_audit_events(occurred_at DESC);
CREATE INDEX IF NOT EXISTS rb_audit_events_actor_idx
  ON rb_audit_events(actor_identity_id, sequence DESC);
CREATE INDEX IF NOT EXISTS rb_audit_events_subject_idx
  ON rb_audit_events(subject_identity_id, sequence DESC);
CREATE INDEX IF NOT EXISTS rb_audit_events_type_idx
  ON rb_audit_events(event_type, sequence DESC);

CREATE OR REPLACE FUNCTION rb_reject_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'rb_audit_events is append-only';
END;
$$;

DROP TRIGGER IF EXISTS rb_audit_events_no_update ON rb_audit_events;
CREATE TRIGGER rb_audit_events_no_update
BEFORE UPDATE OR DELETE ON rb_audit_events
FOR EACH ROW EXECUTE FUNCTION rb_reject_audit_mutation();

COMMENT ON TABLE rb_audit_events IS
  'Append-only security and operational audit log. Hash chain is computed by the application under a transaction-scoped advisory lock. Database owners/superusers remain trusted and can bypass controls.';

DROP TRIGGER IF EXISTS rb_audit_events_no_truncate ON rb_audit_events;
CREATE TRIGGER rb_audit_events_no_truncate
BEFORE TRUNCATE ON rb_audit_events
FOR EACH STATEMENT EXECUTE FUNCTION rb_reject_audit_mutation();

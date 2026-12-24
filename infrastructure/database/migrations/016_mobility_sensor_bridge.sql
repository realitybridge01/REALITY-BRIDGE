BEGIN;
CREATE TABLE IF NOT EXISTS rb_mobility_sensor_events (
 id BIGSERIAL PRIMARY KEY,
 world_id UUID NOT NULL REFERENCES rb_worlds(id) ON DELETE RESTRICT,
 identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
 session_id UUID NOT NULL REFERENCES rb_identity_sessions(id) ON DELETE RESTRICT,
 platform TEXT NOT NULL CHECK(platform IN ('android','ios')),
 activity TEXT NOT NULL CHECK(activity IN ('stationary','walking','running','vehicle','unknown')),
 confidence SMALLINT NOT NULL CHECK(confidence BETWEEN 0 AND 100),
 sampled_at TIMESTAMPTZ NOT NULL,
 received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK(sampled_at <= received_at + interval '5 seconds'),
 CHECK(sampled_at >= received_at - interval '2 minutes')
);
CREATE INDEX IF NOT EXISTS rb_mobility_sensor_latest_idx
 ON rb_mobility_sensor_events(world_id,identity_id,received_at DESC);
CREATE INDEX IF NOT EXISTS rb_mobility_sensor_retention_idx
 ON rb_mobility_sensor_events(received_at);
CREATE OR REPLACE FUNCTION rb_reject_mobility_sensor_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'mobility_sensor_events_are_append_only'; END; $$;
DROP TRIGGER IF EXISTS rb_mobility_sensor_events_immutable ON rb_mobility_sensor_events;
CREATE TRIGGER rb_mobility_sensor_events_immutable
 BEFORE UPDATE OR DELETE OR TRUNCATE ON rb_mobility_sensor_events
 FOR EACH STATEMENT EXECUTE FUNCTION rb_reject_mobility_sensor_mutation();
COMMENT ON TABLE rb_mobility_sensor_events IS 'Append-only, session-authenticated mobile activity observations. Client-provided classification is advisory and not device attestation.';
COMMIT;

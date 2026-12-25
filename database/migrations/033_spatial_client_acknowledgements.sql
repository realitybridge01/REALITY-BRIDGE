BEGIN;

CREATE TABLE IF NOT EXISTS rb_spatial_client_acknowledgements (
  world_id uuid NOT NULL,
  identity_id uuid NOT NULL,
  session_id uuid NOT NULL,
  cursor bigint NOT NULL CHECK (cursor >= 0),
  applied_movement_sequence bigint NOT NULL CHECK (applied_movement_sequence >= 0),
  acknowledged_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (world_id, identity_id, session_id)
);

CREATE INDEX IF NOT EXISTS rb_spatial_client_acknowledgements_recent_idx
  ON rb_spatial_client_acknowledgements (world_id, acknowledged_at DESC);

COMMENT ON TABLE rb_spatial_client_acknowledgements IS
  'Latest durable spatial event cursor confirmed as applied by each authenticated client session.';

COMMIT;

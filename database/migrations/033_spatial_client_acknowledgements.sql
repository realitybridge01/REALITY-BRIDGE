BEGIN;

CREATE TABLE IF NOT EXISTS rb_spatial_client_acknowledgements (
  world_id uuid NOT NULL REFERENCES rb_worlds(id) ON DELETE CASCADE,
  identity_id uuid NOT NULL REFERENCES rb_identities(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES rb_identity_sessions(id) ON DELETE CASCADE,
  cursor bigint NOT NULL CHECK (cursor >= 0),
  applied_movement_sequence bigint NOT NULL CHECK (applied_movement_sequence >= 0),
  acknowledged_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (world_id, identity_id, session_id)
);

CREATE INDEX IF NOT EXISTS rb_spatial_client_acknowledgements_recent_idx
  ON rb_spatial_client_acknowledgements (world_id, acknowledged_at DESC);


CREATE OR REPLACE FUNCTION rb_purge_spatial_client_acknowledgements(p_retention interval DEFAULT interval '30 days')
RETURNS bigint
LANGUAGE plpgsql
AS $$
DECLARE deleted_count bigint;
BEGIN
  IF p_retention < interval '1 day' OR p_retention > interval '90 days' THEN
    RAISE EXCEPTION 'spatial_ack_retention_out_of_range';
  END IF;
  DELETE FROM rb_spatial_client_acknowledgements
  WHERE acknowledged_at < clock_timestamp() - p_retention;
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

COMMENT ON FUNCTION rb_purge_spatial_client_acknowledgements(interval) IS
  'Deletes client acknowledgement rows older than a caller-selected 1-90 day retention window.';

COMMENT ON TABLE rb_spatial_client_acknowledgements IS
  'Latest durable spatial event cursor confirmed as applied by each authenticated client session.';

COMMIT;

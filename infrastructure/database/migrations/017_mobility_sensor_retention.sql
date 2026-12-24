BEGIN;
DROP TRIGGER IF EXISTS rb_mobility_sensor_events_immutable ON rb_mobility_sensor_events;
DROP FUNCTION IF EXISTS rb_reject_mobility_sensor_mutation();
CREATE OR REPLACE FUNCTION rb_purge_mobility_sensor_events(retention INTERVAL DEFAULT interval '30 days')
RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE removed BIGINT;
BEGIN
 IF retention < interval '1 day' OR retention > interval '90 days' THEN
  RAISE EXCEPTION 'retention_must_be_between_1_and_90_days';
 END IF;
 DELETE FROM rb_mobility_sensor_events WHERE received_at < now()-retention;
 GET DIAGNOSTICS removed = ROW_COUNT;
 RETURN removed;
END; $$;
COMMENT ON FUNCTION rb_purge_mobility_sensor_events(INTERVAL) IS 'Explicit retention purge for sensitive mobility telemetry; schedule operationally after privacy review.';
COMMIT;

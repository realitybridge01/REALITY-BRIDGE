BEGIN;

-- RB-04.36 correctness guard: BIGSERIAL values are normally allocated before
-- a transaction commits. Serialize each world's event append and allocate the
-- effective cursor only after acquiring the transaction-scoped world lock.
ALTER TABLE rb_spatial_events
  ALTER COLUMN id DROP DEFAULT;

CREATE OR REPLACE FUNCTION rb_assign_spatial_event_cursor()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(NEW.world_id::text));
  NEW.id := nextval(pg_get_serial_sequence('rb_spatial_events', 'id')::regclass);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS rb_spatial_events_cursor_order ON rb_spatial_events;
CREATE TRIGGER rb_spatial_events_cursor_order
  BEFORE INSERT ON rb_spatial_events
  FOR EACH ROW
  EXECUTE FUNCTION rb_assign_spatial_event_cursor();

COMMENT ON FUNCTION rb_assign_spatial_event_cursor() IS
  'Serializes spatial event inserts per world and allocates the durable cursor after acquiring the transaction lock, preserving commit order within each world.';

COMMIT;

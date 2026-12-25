BEGIN;

-- RB-04.38: PostgreSQL delivers this notification only after the transaction
-- inserting the append-only event commits. Payload contains identifiers only.
CREATE OR REPLACE FUNCTION rb_notify_spatial_event_commit()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM pg_notify(
    'rb_spatial_events',
    json_build_object('worldId', NEW.world_id::text, 'cursor', NEW.id::text)::text
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS rb_spatial_events_notify_commit ON rb_spatial_events;
CREATE TRIGGER rb_spatial_events_notify_commit
  AFTER INSERT ON rb_spatial_events
  FOR EACH ROW
  EXECUTE FUNCTION rb_notify_spatial_event_commit();

COMMENT ON FUNCTION rb_notify_spatial_event_commit() IS
  'Wakes each REALITY BRIDGE API replica after a spatial event commits; PostgreSQL remains the durable source of truth.';

COMMIT;

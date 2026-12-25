BEGIN;

-- RB-04.35: align the append-only spatial event log with event types already
-- emitted by the spatial repository and body simulation.
ALTER TABLE rb_spatial_events
  DROP CONSTRAINT IF EXISTS rb_spatial_events_event_type_check;

ALTER TABLE rb_spatial_events
  ADD CONSTRAINT rb_spatial_events_event_type_check
  CHECK (event_type IN (
    'control.claimed',
    'presence.moved',
    'presence.mode_changed',
    'presence.safety_blocked',
    'body.displaced',
    'body.contact',
    'body.state_changed'
  ));

-- The BIGSERIAL primary key is the durable global replay cursor.
-- This index supports ordered replay within one world.
CREATE INDEX IF NOT EXISTS rb_spatial_events_world_cursor_idx
  ON rb_spatial_events(world_id, id);

COMMENT ON COLUMN rb_spatial_events.id IS
  'Durable global append-only cursor. Gaps across a world are expected because the sequence is global.';

COMMIT;

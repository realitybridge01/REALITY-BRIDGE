BEGIN;

-- RB-04.41: retain the database insert timestamp for measuring event-to-SSE
-- delivery latency. This is an insert-time marker, not an exact commit timestamp.
ALTER TABLE rb_spatial_events
  ADD COLUMN IF NOT EXISTS recorded_at timestamptz NOT NULL DEFAULT clock_timestamp();

COMMENT ON COLUMN rb_spatial_events.recorded_at IS
  'Database insert-time marker used for aggregate event-to-SSE latency diagnostics; transaction commit may occur later.';

COMMIT;

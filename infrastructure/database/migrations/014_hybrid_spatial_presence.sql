BEGIN;
ALTER TABLE rb_world_memberships
 ADD COLUMN IF NOT EXISTS presence_mode TEXT NOT NULL DEFAULT 'remote'
   CHECK (presence_mode IN ('remote','physical','spectator')),
 ADD COLUMN IF NOT EXISTS spatial_x DOUBLE PRECISION NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS spatial_y DOUBLE PRECISION NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS spatial_z DOUBLE PRECISION NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS rotation_x DOUBLE PRECISION NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS rotation_y DOUBLE PRECISION NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS rotation_z DOUBLE PRECISION NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS rotation_w DOUBLE PRECISION NOT NULL DEFAULT 1,
 ADD COLUMN IF NOT EXISTS position_accuracy_m DOUBLE PRECISION,
 ADD COLUMN IF NOT EXISTS motion_state TEXT NOT NULL DEFAULT 'unknown'
   CHECK (motion_state IN ('stationary','walking','running','vehicle','unknown')),
 ADD COLUMN IF NOT EXISTS movement_sequence BIGINT NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS spatial_updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE rb_world_memberships
 ADD CONSTRAINT rb_world_memberships_spatial_finite_ck CHECK (
   spatial_x > '-Infinity'::float8 AND spatial_x < 'Infinity'::float8 AND
   spatial_y > '-Infinity'::float8 AND spatial_y < 'Infinity'::float8 AND
   spatial_z > '-Infinity'::float8 AND spatial_z < 'Infinity'::float8
 );
CREATE INDEX IF NOT EXISTS rb_world_memberships_spatial_grid_idx
 ON rb_world_memberships(world_id,instance_id,membership_state,spatial_x,spatial_y);
CREATE TABLE IF NOT EXISTS rb_spatial_control_leases (
 membership_id UUID PRIMARY KEY REFERENCES rb_world_memberships(id) ON DELETE CASCADE,
 identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE CASCADE,
 session_id UUID NOT NULL REFERENCES rb_identity_sessions(id) ON DELETE CASCADE,
 control_mode TEXT NOT NULL CHECK (control_mode IN ('remote','physical','spectator')),
 issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 expires_at TIMESTAMPTZ NOT NULL,
 CHECK (expires_at > issued_at)
);
CREATE INDEX IF NOT EXISTS rb_spatial_control_lease_expiry_idx ON rb_spatial_control_leases(expires_at);
CREATE TABLE IF NOT EXISTS rb_spatial_safety_zones (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 world_id UUID NOT NULL REFERENCES rb_worlds(id) ON DELETE RESTRICT,
 zone_key TEXT NOT NULL,
 safety_level TEXT NOT NULL CHECK (safety_level IN ('restricted','caution')),
 geometry JSONB NOT NULL CHECK (jsonb_typeof(geometry)='object'),
 active BOOLEAN NOT NULL DEFAULT true,
 source TEXT NOT NULL DEFAULT 'operator',
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(world_id,zone_key)
);
CREATE INDEX IF NOT EXISTS rb_spatial_safety_zones_active_idx
 ON rb_spatial_safety_zones(world_id,active,safety_level);
CREATE TABLE IF NOT EXISTS rb_spatial_events (
 id BIGSERIAL PRIMARY KEY,
 world_id UUID NOT NULL REFERENCES rb_worlds(id) ON DELETE RESTRICT,
 membership_id UUID NOT NULL REFERENCES rb_world_memberships(id) ON DELETE RESTRICT,
 identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
 event_type TEXT NOT NULL CHECK(event_type IN ('control.claimed','presence.moved','presence.mode_changed','presence.safety_blocked')),
 payload JSONB NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(payload)='object'),
 occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rb_spatial_events_membership_idx ON rb_spatial_events(membership_id,id DESC);
CREATE OR REPLACE FUNCTION rb_reject_spatial_event_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'spatial_events_are_append_only'; END; $$;
DROP TRIGGER IF EXISTS rb_spatial_events_immutable ON rb_spatial_events;
CREATE TRIGGER rb_spatial_events_immutable
 BEFORE UPDATE OR DELETE OR TRUNCATE ON rb_spatial_events
 FOR EACH STATEMENT EXECUTE FUNCTION rb_reject_spatial_event_mutation();
COMMENT ON TABLE rb_spatial_control_leases IS 'Single active controller lease per membership; remote and physical control cannot race.';
COMMENT ON TABLE rb_spatial_safety_zones IS 'Operator-curated geofences. Client GPS is never treated as a safety guarantee.';
COMMENT ON TABLE rb_spatial_events IS 'Append-only audit stream for hybrid spatial movement and control.';
COMMIT;
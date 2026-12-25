BEGIN;
ALTER TABLE rb_spatial_walls ADD CONSTRAINT rb_spatial_walls_id_instance_world_uq UNIQUE(id,instance_id,world_id);
CREATE TABLE IF NOT EXISTS rb_spatial_rooms (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), world_id UUID NOT NULL, instance_id UUID NOT NULL,
 room_key TEXT NOT NULL CHECK(room_key ~ '^[a-zA-Z0-9_-]{2,96}$'),
 display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 120),
 vertices JSONB NOT NULL CHECK(jsonb_typeof(vertices)='array' AND jsonb_array_length(vertices) BETWEEN 4 AND 129),
 min_x DOUBLE PRECISION NOT NULL, max_x DOUBLE PRECISION NOT NULL, min_y DOUBLE PRECISION NOT NULL, max_y DOUBLE PRECISION NOT NULL,
 floor_z DOUBLE PRECISION NOT NULL, ceiling_z DOUBLE PRECISION NOT NULL,
 lifecycle_state TEXT NOT NULL DEFAULT 'active' CHECK(lifecycle_state IN ('active','disabled','retired')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CONSTRAINT rb_spatial_rooms_world_instance_fk FOREIGN KEY(instance_id,world_id) REFERENCES rb_world_instances(id,world_id) ON DELETE RESTRICT,
 CONSTRAINT rb_spatial_rooms_id_instance_world_uq UNIQUE(id,instance_id,world_id),
 CONSTRAINT rb_spatial_rooms_key_uq UNIQUE(instance_id,room_key),
 CONSTRAINT rb_spatial_rooms_bounds_ck CHECK(min_x<=max_x AND min_y<=max_y AND max_x-min_x<=500 AND max_y-min_y<=500 AND floor_z<ceiling_z AND abs(min_x)<=1000000 AND abs(max_x)<=1000000 AND abs(min_y)<=1000000 AND abs(max_y)<=1000000 AND abs(floor_z)<=1000000 AND abs(ceiling_z)<=1000000)
);
CREATE INDEX IF NOT EXISTS rb_spatial_rooms_active_bounds_idx ON rb_spatial_rooms(instance_id,lifecycle_state,min_x,max_x,min_y,max_y);
CREATE TABLE IF NOT EXISTS rb_spatial_room_portals (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), world_id UUID NOT NULL, instance_id UUID NOT NULL,
 portal_key TEXT NOT NULL CHECK(portal_key ~ '^[a-zA-Z0-9_-]{2,96}$'),
 room_a_id UUID NOT NULL, room_b_id UUID NOT NULL, wall_id UUID NOT NULL, opening_index SMALLINT NOT NULL CHECK(opening_index BETWEEN 0 AND 31),
 lifecycle_state TEXT NOT NULL DEFAULT 'active' CHECK(lifecycle_state IN ('active','disabled','retired')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CONSTRAINT rb_spatial_room_portals_world_instance_fk FOREIGN KEY(instance_id,world_id) REFERENCES rb_world_instances(id,world_id) ON DELETE RESTRICT,
 CONSTRAINT rb_spatial_room_portals_room_a_fk FOREIGN KEY(room_a_id,instance_id,world_id) REFERENCES rb_spatial_rooms(id,instance_id,world_id) ON DELETE RESTRICT,
 CONSTRAINT rb_spatial_room_portals_room_b_fk FOREIGN KEY(room_b_id,instance_id,world_id) REFERENCES rb_spatial_rooms(id,instance_id,world_id) ON DELETE RESTRICT,
 CONSTRAINT rb_spatial_room_portals_wall_fk FOREIGN KEY(wall_id,instance_id,world_id) REFERENCES rb_spatial_walls(id,instance_id,world_id) ON DELETE RESTRICT,
 CONSTRAINT rb_spatial_room_portals_distinct_rooms_ck CHECK(room_a_id<>room_b_id),
 CONSTRAINT rb_spatial_room_portals_key_uq UNIQUE(instance_id,portal_key),
 CONSTRAINT rb_spatial_room_portals_wall_opening_uq UNIQUE(wall_id,opening_index)
);
CREATE INDEX IF NOT EXISTS rb_spatial_room_portals_room_a_idx ON rb_spatial_room_portals(instance_id,lifecycle_state,room_a_id);
CREATE INDEX IF NOT EXISTS rb_spatial_room_portals_room_b_idx ON rb_spatial_room_portals(instance_id,lifecycle_state,room_b_id);
COMMENT ON TABLE rb_spatial_rooms IS 'Instance-scoped convex room floor footprints and vertical extents; these are navigable regions, not solid collision volumes.';
COMMENT ON TABLE rb_spatial_room_portals IS 'Explicit room-to-room graph edges bound to a wall opening index; runtime traversal requires the referenced wall opening to be open.';
CREATE OR REPLACE VIEW rb_spatial_room_connections AS
 SELECT p.id AS portal_id,p.world_id,p.instance_id,p.room_a_id,p.room_b_id,p.wall_id,p.opening_index
 FROM rb_spatial_room_portals p
 JOIN rb_spatial_walls w ON w.id=p.wall_id AND w.instance_id=p.instance_id AND w.world_id=p.world_id
 WHERE p.lifecycle_state='active' AND w.lifecycle_state='active'
  AND jsonb_typeof(w.openings -> p.opening_index::integer)='object'
  AND w.openings -> p.opening_index::integer ->> 'state'='open';
COMMENT ON VIEW rb_spatial_room_connections IS 'Active bidirectional room-graph edges; only portals whose referenced wall opening is currently open are exposed.';
COMMIT;
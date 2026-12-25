BEGIN;

-- Solid convex footprints provide bounded static polygon geometry. The first
-- supported shape is a single convex ring; holes and concave polygons are rejected.
CREATE TABLE IF NOT EXISTS rb_spatial_static_polygons (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 world_id UUID NOT NULL,
 instance_id UUID NOT NULL,
 polygon_key TEXT NOT NULL CHECK(polygon_key ~ '^[a-zA-Z0-9_-]{2,96}$'),
 vertices JSONB NOT NULL CHECK(jsonb_typeof(vertices)='array' AND jsonb_array_length(vertices) BETWEEN 4 AND 129),
 min_x DOUBLE PRECISION NOT NULL,
 max_x DOUBLE PRECISION NOT NULL,
 min_y DOUBLE PRECISION NOT NULL,
 max_y DOUBLE PRECISION NOT NULL,
 min_z DOUBLE PRECISION NOT NULL,
 max_z DOUBLE PRECISION NOT NULL,
 lifecycle_state TEXT NOT NULL DEFAULT 'active'
   CHECK(lifecycle_state IN ('active','disabled','retired')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CONSTRAINT rb_spatial_static_polygons_world_instance_fk
   FOREIGN KEY(instance_id,world_id)
   REFERENCES rb_world_instances(id,world_id) ON DELETE RESTRICT,
 CONSTRAINT rb_spatial_static_polygons_key_uq UNIQUE(instance_id,polygon_key),
 CONSTRAINT rb_spatial_static_polygons_bounds_ck CHECK(
   min_x <= max_x AND min_y <= max_y AND min_z < max_z
   AND max_x-min_x <= 200 AND max_y-min_y <= 200
   AND abs(min_x)<=1000000 AND abs(max_x)<=1000000
   AND abs(min_y)<=1000000 AND abs(max_y)<=1000000
   AND abs(min_z)<=1000000 AND abs(max_z)<=1000000
 )
);

CREATE INDEX IF NOT EXISTS rb_spatial_static_polygons_active_bounds_idx
 ON rb_spatial_static_polygons(instance_id,lifecycle_state,min_x,max_x,min_y,max_y);

COMMENT ON TABLE rb_spatial_static_polygons IS
 'Instance-scoped solid convex polygon footprints for authoritative virtual movement collision. Physical LIVE presence is not constrained by virtual geometry.';

COMMIT;

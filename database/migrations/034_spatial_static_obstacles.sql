BEGIN;

-- Static collision geometry is scoped to one runtime instance. Geometry is
-- represented as a vertical cylinder for this bounded first integration.
CREATE TABLE IF NOT EXISTS rb_spatial_static_obstacles (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 world_id UUID NOT NULL,
 instance_id UUID NOT NULL,
 obstacle_key TEXT NOT NULL CHECK(obstacle_key ~ '^[a-zA-Z0-9_-]{2,96}$'),
 spatial_x DOUBLE PRECISION NOT NULL,
 spatial_y DOUBLE PRECISION NOT NULL,
 spatial_z DOUBLE PRECISION NOT NULL DEFAULT 0,
 radius_m DOUBLE PRECISION NOT NULL CHECK(radius_m > 0 AND radius_m <= 100),
 min_z DOUBLE PRECISION NOT NULL,
 max_z DOUBLE PRECISION NOT NULL,
 lifecycle_state TEXT NOT NULL DEFAULT 'active'
   CHECK(lifecycle_state IN ('active','disabled','retired')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CONSTRAINT rb_spatial_static_obstacles_world_instance_fk
   FOREIGN KEY(instance_id,world_id)
   REFERENCES rb_world_instances(id,world_id) ON DELETE RESTRICT,
 CONSTRAINT rb_spatial_static_obstacles_key_uq UNIQUE(instance_id,obstacle_key),
 CONSTRAINT rb_spatial_static_obstacles_bounds_ck CHECK(
   spatial_x > '-Infinity'::float8 AND spatial_x < 'Infinity'::float8
   AND spatial_y > '-Infinity'::float8 AND spatial_y < 'Infinity'::float8
   AND spatial_z > '-Infinity'::float8 AND spatial_z < 'Infinity'::float8
   AND min_z > '-Infinity'::float8 AND min_z < 'Infinity'::float8
   AND max_z > '-Infinity'::float8 AND max_z < 'Infinity'::float8
   AND min_z < max_z
   AND abs(spatial_x) <= 1000000 AND abs(spatial_y) <= 1000000
   AND abs(spatial_z) <= 1000000 AND abs(min_z) <= 1000000
   AND abs(max_z) <= 1000000
 )
);

CREATE INDEX IF NOT EXISTS rb_spatial_static_obstacles_active_grid_idx
 ON rb_spatial_static_obstacles(instance_id,lifecycle_state,spatial_x,spatial_y);

COMMENT ON TABLE rb_spatial_static_obstacles IS
 'Instance-scoped static collision cylinders used by authoritative virtual movement. Physical LIVE presence does not collide with this geometry.';

COMMIT;

BEGIN;
CREATE TABLE IF NOT EXISTS rb_spatial_walls (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 world_id UUID NOT NULL, instance_id UUID NOT NULL,
 wall_key TEXT NOT NULL CHECK(wall_key ~ '^[a-zA-Z0-9_-]{2,96}$'),
 start_x DOUBLE PRECISION NOT NULL, start_y DOUBLE PRECISION NOT NULL,
 end_x DOUBLE PRECISION NOT NULL, end_y DOUBLE PRECISION NOT NULL,
 thickness_m DOUBLE PRECISION NOT NULL CHECK(thickness_m BETWEEN 0.02 AND 2),
 min_z DOUBLE PRECISION NOT NULL, max_z DOUBLE PRECISION NOT NULL,
 openings JSONB NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(openings)='array' AND jsonb_array_length(openings)<=32),
 lifecycle_state TEXT NOT NULL DEFAULT 'active' CHECK(lifecycle_state IN ('active','disabled','retired')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CONSTRAINT rb_spatial_walls_world_instance_fk FOREIGN KEY(instance_id,world_id) REFERENCES rb_world_instances(id,world_id) ON DELETE RESTRICT,
 CONSTRAINT rb_spatial_walls_key_uq UNIQUE(instance_id,wall_key),
 CONSTRAINT rb_spatial_walls_geometry_ck CHECK(
  abs(start_x)<=1000000 AND abs(start_y)<=1000000 AND abs(end_x)<=1000000 AND abs(end_y)<=1000000
  AND sqrt((end_x-start_x)^2+(end_y-start_y)^2)>=0.1 AND min_z<max_z
  AND abs(min_z)<=1000000 AND abs(max_z)<=1000000
 )
);
CREATE INDEX IF NOT EXISTS rb_spatial_walls_active_bounds_idx ON rb_spatial_walls(instance_id,lifecycle_state,start_x,end_x,start_y,end_y);
COMMENT ON TABLE rb_spatial_walls IS 'Instance-scoped wall segments. Open opening intervals are traversable; closed intervals remain solid. Physical LIVE presence is not constrained.';
COMMIT;
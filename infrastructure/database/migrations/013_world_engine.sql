BEGIN;
CREATE TABLE IF NOT EXISTS rb_worlds (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 world_key TEXT NOT NULL UNIQUE CHECK(world_key ~ '^[a-z0-9][a-z0-9_-]{2,63}$'),
 name TEXT NOT NULL CHECK(char_length(trim(name)) BETWEEN 1 AND 120),
 description TEXT NOT NULL DEFAULT '',
 world_kind TEXT NOT NULL CHECK(world_kind IN ('planetary','city','territory','private','experience')),
 lifecycle_state TEXT NOT NULL DEFAULT 'draft' CHECK(lifecycle_state IN ('draft','published','maintenance','archived')),
 visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('private','unlisted','public')),
 coordinate_system TEXT NOT NULL DEFAULT 'local-meters' CHECK(coordinate_system IN ('local-meters','wgs84')),
 spatial_config JSONB NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(spatial_config)='object'),
 simulation_config JSONB NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(simulation_config)='object'),
 owner_identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 published_at TIMESTAMPTZ,
 archived_at TIMESTAMPTZ,
 CHECK((lifecycle_state='archived')=(archived_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS rb_worlds_discovery_idx ON rb_worlds(lifecycle_state,visibility,updated_at DESC);
CREATE TABLE IF NOT EXISTS rb_world_regions (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 world_id UUID NOT NULL REFERENCES rb_worlds(id) ON DELETE RESTRICT,
 parent_region_id UUID REFERENCES rb_world_regions(id) ON DELETE RESTRICT,
 region_key TEXT NOT NULL CHECK(region_key ~ '^[a-zA-Z0-9_-]{2,64}$'),
 name TEXT NOT NULL CHECK(char_length(trim(name)) BETWEEN 1 AND 120),
 region_kind TEXT NOT NULL CHECK(region_kind IN ('continent','country','territory','region','zone','cell','district','landmark')),
 boundary JSONB NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(boundary)='object'),
 properties JSONB NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(properties)='object'),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(world_id,region_key),
 UNIQUE(id,world_id)
);
CREATE INDEX IF NOT EXISTS rb_world_regions_parent_idx ON rb_world_regions(world_id,parent_region_id);
CREATE TABLE IF NOT EXISTS rb_world_instances (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 world_id UUID NOT NULL REFERENCES rb_worlds(id) ON DELETE RESTRICT,
 instance_key TEXT NOT NULL,
 lifecycle_state TEXT NOT NULL DEFAULT 'running' CHECK(lifecycle_state IN ('running','draining','stopped')),
 capacity INTEGER NOT NULL DEFAULT 100 CHECK(capacity BETWEEN 1 AND 10000),
 current_population INTEGER NOT NULL DEFAULT 0 CHECK(current_population>=0 AND current_population<=capacity),
 region_id UUID REFERENCES rb_world_regions(id) ON DELETE RESTRICT,
 host_node TEXT,
 started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(world_id,instance_key)
);
CREATE INDEX IF NOT EXISTS rb_world_instances_available_idx ON rb_world_instances(world_id,lifecycle_state,current_population);
CREATE TABLE IF NOT EXISTS rb_world_memberships (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 world_id UUID NOT NULL REFERENCES rb_worlds(id) ON DELETE RESTRICT,
 instance_id UUID NOT NULL REFERENCES rb_world_instances(id) ON DELETE RESTRICT,
 identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
 avatar_id UUID REFERENCES rb_avatars(id) ON DELETE RESTRICT,
 membership_state TEXT NOT NULL DEFAULT 'active' CHECK(membership_state IN ('active','suspended','left')),
 position JSONB NOT NULL DEFAULT '{"x":0,"y":0,"z":0}'::jsonb CHECK(jsonb_typeof(position)='object'),
 rotation JSONB NOT NULL DEFAULT '{"x":0,"y":0,"z":0,"w":1}'::jsonb CHECK(jsonb_typeof(rotation)='object'),
 last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 left_at TIMESTAMPTZ,
 CHECK((membership_state='left')=(left_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS rb_world_memberships_one_active_uq ON rb_world_memberships(world_id,identity_id) WHERE membership_state='active';
CREATE INDEX IF NOT EXISTS rb_world_memberships_instance_idx ON rb_world_memberships(instance_id,membership_state,last_seen_at DESC);
CREATE TABLE IF NOT EXISTS rb_world_state_events (
 id BIGSERIAL PRIMARY KEY,
 world_id UUID NOT NULL REFERENCES rb_worlds(id) ON DELETE RESTRICT,
 instance_id UUID REFERENCES rb_world_instances(id) ON DELETE RESTRICT,
 identity_id UUID REFERENCES rb_identities(id) ON DELETE RESTRICT,
 event_type TEXT NOT NULL CHECK(event_type ~ '^[a-z][a-z0-9_.:-]{2,95}$'),
 payload JSONB NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(payload)='object'),
 occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rb_world_state_events_world_idx ON rb_world_state_events(world_id,occurred_at DESC);
CREATE INDEX IF NOT EXISTS rb_world_state_events_instance_idx ON rb_world_state_events(instance_id,id);
COMMENT ON TABLE rb_worlds IS 'Persistent logical worlds independent from runtime instances and rendering clients.';
COMMENT ON TABLE rb_world_memberships IS 'Identity presence and canonical avatar binding in a world; one active membership per world and identity.';
COMMENT ON TABLE rb_world_state_events IS 'Append-only domain event stream foundation for persistent world state.';
COMMIT;

BEGIN;
-- Composite references prevent a region or instance from being attached to another world.
ALTER TABLE rb_world_instances
 ADD CONSTRAINT rb_world_instances_id_world_uq UNIQUE(id,world_id);
ALTER TABLE rb_world_regions
 ADD CONSTRAINT rb_world_regions_parent_same_world_fk
 FOREIGN KEY(parent_region_id,world_id) REFERENCES rb_world_regions(id,world_id)
 ON DELETE RESTRICT NOT VALID;
ALTER TABLE rb_world_instances
 ADD CONSTRAINT rb_world_instances_region_same_world_fk
 FOREIGN KEY(region_id,world_id) REFERENCES rb_world_regions(id,world_id)
 ON DELETE RESTRICT NOT VALID;
ALTER TABLE rb_world_memberships
 ADD CONSTRAINT rb_world_memberships_instance_same_world_fk
 FOREIGN KEY(instance_id,world_id) REFERENCES rb_world_instances(id,world_id)
 ON DELETE RESTRICT NOT VALID;
-- Events are immutable; domain state changes must be represented by new events.
CREATE OR REPLACE FUNCTION rb_reject_world_event_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'world_state_events_are_append_only'; END; $$;
DROP TRIGGER IF EXISTS rb_world_state_events_immutable ON rb_world_state_events;
CREATE TRIGGER rb_world_state_events_immutable
 BEFORE UPDATE OR DELETE OR TRUNCATE ON rb_world_state_events
 FOR EACH STATEMENT EXECUTE FUNCTION rb_reject_world_event_mutation();
COMMENT ON CONSTRAINT rb_world_regions_parent_same_world_fk ON rb_world_regions IS 'NOT VALID during rollout; validates new writes and can be validated after existing-data audit.';
COMMENT ON CONSTRAINT rb_world_instances_region_same_world_fk ON rb_world_instances IS 'NOT VALID during rollout; validates new writes and can be validated after existing-data audit.';
COMMENT ON CONSTRAINT rb_world_memberships_instance_same_world_fk ON rb_world_memberships IS 'NOT VALID during rollout; validates new writes and can be validated after existing-data audit.';
COMMIT;
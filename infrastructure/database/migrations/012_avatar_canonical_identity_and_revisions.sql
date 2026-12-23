BEGIN;

-- Human identities have one canonical embodiment. Artificial principals may
-- maintain multiple embodiments for simulation/testing workflows.
CREATE OR REPLACE FUNCTION rb_enforce_single_human_avatar()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE v_type TEXT;
BEGIN
  SELECT identity_type INTO v_type FROM rb_identities
   WHERE id=NEW.identity_id AND status='active' FOR UPDATE;
  IF v_type IS NULL THEN RAISE EXCEPTION 'avatar_owner_inactive_or_missing'; END IF;
  IF v_type='human' AND NEW.lifecycle_state <> 'archived' THEN
    IF EXISTS (SELECT 1 FROM rb_avatars a
      WHERE a.identity_id=NEW.identity_id AND a.lifecycle_state <> 'archived'
        AND a.id IS DISTINCT FROM NEW.id) THEN
      RAISE EXCEPTION 'human_identity_has_canonical_avatar';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS rb_avatars_single_human_avatar_trg ON rb_avatars;
CREATE TRIGGER rb_avatars_single_human_avatar_trg
BEFORE INSERT OR UPDATE OF identity_id,lifecycle_state ON rb_avatars
FOR EACH ROW EXECUTE FUNCTION rb_enforce_single_human_avatar();

CREATE TABLE IF NOT EXISTS rb_avatar_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  avatar_id UUID NOT NULL REFERENCES rb_avatars(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL CHECK (version > 0),
  display_name TEXT NOT NULL,
  visibility TEXT NOT NULL CHECK (visibility IN ('private','unlisted','public')),
  appearance JSONB NOT NULL CHECK (jsonb_typeof(appearance)='object'),
  asset_manifest JSONB NOT NULL CHECK (jsonb_typeof(asset_manifest)='object'),
  actor_identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(avatar_id,version)
);
CREATE INDEX IF NOT EXISTS rb_avatar_revisions_history_idx
 ON rb_avatar_revisions(avatar_id,version DESC);

CREATE OR REPLACE FUNCTION rb_snapshot_avatar_revision()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.version <> OLD.version THEN
    INSERT INTO rb_avatar_revisions
      (avatar_id,version,display_name,visibility,appearance,asset_manifest,actor_identity_id)
    VALUES (NEW.id,OLD.version,OLD.display_name,OLD.visibility,OLD.appearance,OLD.asset_manifest,
      COALESCE(NULLIF(current_setting('rb.actor_identity_id',true),''),'00000000-0000-0000-0000-000000000000')::uuid);
  END IF;
  RETURN NEW;
END $$;
-- Snapshot insertion is deliberately handled by the application transaction,
-- where the authenticated actor is known; this trigger is not installed.
DROP FUNCTION rb_snapshot_avatar_revision();

COMMIT;

-- RB-02 Multi-view and expression-specific face capture assets.
-- Binary data remains in private object storage; this table stores only metadata.
BEGIN;

-- A reconstruction may now reference several independently captured images.
ALTER TABLE rb_avatar_face_reconstructions
  ALTER COLUMN source_storage_key DROP NOT NULL;

CREATE TABLE IF NOT EXISTS rb_avatar_face_capture_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reconstruction_id uuid NOT NULL REFERENCES rb_avatar_face_reconstructions(id) ON DELETE CASCADE,
  view_type text NOT NULL CHECK (view_type IN ('front','three_quarter_left','three_quarter_right','profile_left','profile_right')),
  expression text NOT NULL CHECK (expression IN ('neutral','smiling','frowning','eyes_squinting')),
  storage_key text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp')),
  sha256 char(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CHECK (byte_size BETWEEN 1 AND 10485760),
  captured_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reconstruction_id, view_type, expression)
);

CREATE INDEX IF NOT EXISTS rb_avatar_face_capture_assets_job_idx
  ON rb_avatar_face_capture_assets(reconstruction_id, created_at);

CREATE OR REPLACE FUNCTION rb_enforce_face_capture_set_limits()
RETURNS trigger LANGUAGE plpgsql AS $capture_guard$
DECLARE
  v_count integer;
  v_bytes bigint;
BEGIN
  -- Serialize additions to a capture set and ensure the parent still exists.
  PERFORM 1 FROM rb_avatar_face_reconstructions
    WHERE id = NEW.reconstruction_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'face_reconstruction_not_found' USING ERRCODE = '23503';
  END IF;

  SELECT count(*), COALESCE(sum(byte_size), 0)
    INTO v_count, v_bytes
    FROM rb_avatar_face_capture_assets
    WHERE reconstruction_id = NEW.reconstruction_id
      AND id IS DISTINCT FROM NEW.id;

  IF v_count >= 7 THEN
    RAISE EXCEPTION 'face_capture_set_exceeds_seven_images' USING ERRCODE = '23514';
  END IF;
  IF v_bytes + NEW.byte_size > 52428800 THEN
    RAISE EXCEPTION 'face_capture_set_exceeds_fifty_mib' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$capture_guard$;

DROP TRIGGER IF EXISTS rb_avatar_face_capture_set_limits_guard ON rb_avatar_face_capture_assets;
CREATE TRIGGER rb_avatar_face_capture_set_limits_guard
  BEFORE INSERT OR UPDATE OF reconstruction_id, byte_size
  ON rb_avatar_face_capture_assets
  FOR EACH ROW EXECUTE FUNCTION rb_enforce_face_capture_set_limits();

COMMIT;

-- RB-02 Face reconstruction intake. Binary files remain in private object storage.
BEGIN;
CREATE TABLE IF NOT EXISTS rb_avatar_face_reconstructions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 avatar_id uuid NOT NULL REFERENCES rb_avatars(id) ON DELETE CASCADE,
 identity_id uuid NOT NULL REFERENCES rb_identities(id) ON DELETE CASCADE,
 source_storage_key text NOT NULL UNIQUE,
 source_mime_type text NOT NULL CHECK (source_mime_type IN ('image/jpeg','image/png','image/webp')),
 source_sha256 char(64) NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
 source_bytes bigint NOT NULL CHECK (source_bytes BETWEEN 1 AND 10485760),
 presentation_style text NOT NULL CHECK (presentation_style IN ('masculine','feminine','neutral')),
 consent_version text NOT NULL, consented_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','review_required','completed','failed','cancelled','source_deleted')),
 provider_key text, provider_job_id text,
 result_asset_manifest jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(result_asset_manifest) = 'object'),
 failure_code text,
 source_delete_after timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
 source_deleted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (length(consent_version) BETWEEN 1 AND 40),
 CHECK ((status = 'source_deleted') = (source_deleted_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS rb_avatar_face_reconstructions_owner_idx ON rb_avatar_face_reconstructions(identity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS rb_avatar_face_reconstructions_queue_idx ON rb_avatar_face_reconstructions(status, created_at) WHERE status IN ('queued','processing');
CREATE UNIQUE INDEX IF NOT EXISTS rb_avatar_face_reconstructions_one_active_per_avatar ON rb_avatar_face_reconstructions(avatar_id) WHERE status IN ('queued','processing','review_required');
CREATE OR REPLACE FUNCTION rb_enforce_avatar_face_reconstruction_owner()
RETURNS trigger LANGUAGE plpgsql AS $face_guard$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM rb_avatars a WHERE a.id = NEW.avatar_id AND a.identity_id = NEW.identity_id) THEN
    RAISE EXCEPTION 'face_reconstruction_avatar_owner_mismatch' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$face_guard$;
DROP TRIGGER IF EXISTS rb_avatar_face_reconstruction_owner_guard ON rb_avatar_face_reconstructions;
CREATE TRIGGER rb_avatar_face_reconstruction_owner_guard
  BEFORE INSERT OR UPDATE OF avatar_id, identity_id ON rb_avatar_face_reconstructions
  FOR EACH ROW EXECUTE FUNCTION rb_enforce_avatar_face_reconstruction_owner();

COMMIT;
-- RB-02: durable worker leases, retry scheduling and validated face profile storage.
BEGIN;

ALTER TABLE rb_avatar_face_reconstructions
  ADD COLUMN IF NOT EXISTS processing_attempts integer NOT NULL DEFAULT 0
    CHECK (processing_attempts BETWEEN 0 AND 10),
  ADD COLUMN IF NOT EXISTS processing_lease_until timestamptz,
  ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS last_error_code text,
  ADD COLUMN IF NOT EXISTS face_detail_profile jsonb
    CHECK (face_detail_profile IS NULL OR jsonb_typeof(face_detail_profile) = 'object');

CREATE INDEX IF NOT EXISTS rb_avatar_face_reconstructions_worker_due_idx
  ON rb_avatar_face_reconstructions(next_attempt_at, created_at)
  WHERE status IN ('queued','processing');

COMMIT;

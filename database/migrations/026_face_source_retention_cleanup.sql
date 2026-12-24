-- RB-02: enforce source-image retention with a retryable cleanup lease.
BEGIN;

DO $$
DECLARE constraint_name text;
BEGIN
  SELECT c.conname INTO constraint_name
  FROM pg_constraint c
  WHERE c.conrelid = 'rb_avatar_face_reconstructions'::regclass
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) LIKE '%source_deleted_at%'
    AND pg_get_constraintdef(c.oid) LIKE '%source_deleted%';
  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE rb_avatar_face_reconstructions DROP CONSTRAINT %I', constraint_name);
  END IF;
END $$;

ALTER TABLE rb_avatar_face_reconstructions
  ADD CONSTRAINT rb_face_source_deleted_status_requires_timestamp
  CHECK (status <> 'source_deleted' OR source_deleted_at IS NOT NULL),
  ADD COLUMN IF NOT EXISTS source_cleanup_attempts integer NOT NULL DEFAULT 0
    CHECK (source_cleanup_attempts BETWEEN 0 AND 20),
  ADD COLUMN IF NOT EXISTS source_cleanup_lease_until timestamptz,
  ADD COLUMN IF NOT EXISTS source_cleanup_error text;

CREATE INDEX IF NOT EXISTS rb_face_source_cleanup_due_idx
  ON rb_avatar_face_reconstructions(source_delete_after, created_at)
  WHERE source_deleted_at IS NULL AND status NOT IN ('queued','processing');

COMMIT;

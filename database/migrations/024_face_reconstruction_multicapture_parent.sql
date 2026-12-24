-- RB-02: permit a reconstruction parent to own multiple capture assets.
-- Migration 023 introduced child capture rows; the legacy single-image columns
-- must be nullable so a new multi-capture job does not require a fake primary image.
BEGIN;

ALTER TABLE rb_avatar_face_reconstructions
  ALTER COLUMN source_mime_type DROP NOT NULL,
  ALTER COLUMN source_sha256 DROP NOT NULL,
  ALTER COLUMN source_bytes DROP NOT NULL;

COMMIT;

BEGIN;
CREATE TABLE IF NOT EXISTS rb_avatars (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
 avatar_key TEXT NOT NULL CHECK (avatar_key ~ '^[a-zA-Z0-9_-]{3,64}$'),
 display_name TEXT NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 1 AND 80),
 avatar_kind TEXT NOT NULL CHECK (avatar_kind IN ('humanoid','creature','abstract','custom')),
 rig_type TEXT NOT NULL CHECK (rig_type IN ('humanoid','quadruped','none','custom')),
 lifecycle_state TEXT NOT NULL DEFAULT 'draft' CHECK (lifecycle_state IN ('draft','active','archived')),
 visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','unlisted','public')),
 appearance JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(appearance) = 'object'),
 asset_manifest JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(asset_manifest) = 'object'),
 is_default BOOLEAN NOT NULL DEFAULT false,
 version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 archived_at TIMESTAMPTZ,
 UNIQUE(identity_id, avatar_key),
 CHECK ((lifecycle_state = 'archived') = (archived_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS rb_avatars_one_default_per_identity_uq
 ON rb_avatars(identity_id) WHERE is_default = true AND lifecycle_state <> 'archived';
CREATE INDEX IF NOT EXISTS rb_avatars_identity_state_idx
 ON rb_avatars(identity_id, lifecycle_state, updated_at DESC);
CREATE INDEX IF NOT EXISTS rb_avatars_public_idx
 ON rb_avatars(visibility, updated_at DESC)
 WHERE lifecycle_state = 'active' AND visibility = 'public';
COMMENT ON TABLE rb_avatars IS 'Renderer-neutral embodiment profiles owned by human or artificial identities. Binary assets are managed by a later asset service.';
COMMIT;
BEGIN;

CREATE TABLE IF NOT EXISTS rb_identities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_type TEXT NOT NULL CHECK (identity_type IN ('human', 'artificial')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'suspended', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rb_identity_profiles (
  identity_id UUID PRIMARY KEY
    REFERENCES rb_identities(id) ON DELETE RESTRICT,
  handle TEXT NOT NULL
    CHECK (handle ~ '^[a-zA-Z0-9_]{3,32}$'),
  display_name TEXT NOT NULL
    CHECK (char_length(trim(display_name)) BETWEEN 1 AND 80),
  email TEXT,
  phone TEXT,
  public_metadata JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(public_metadata) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS rb_identity_profiles_handle_ci_uq
  ON rb_identity_profiles (lower(handle));

CREATE UNIQUE INDEX IF NOT EXISTS rb_identity_profiles_email_ci_uq
  ON rb_identity_profiles (lower(email))
  WHERE email IS NOT NULL;

CREATE INDEX IF NOT EXISTS rb_identities_status_idx
  ON rb_identities (status);

CREATE INDEX IF NOT EXISTS rb_identities_type_idx
  ON rb_identities (identity_type);

COMMIT;

CREATE TABLE IF NOT EXISTS rb_identity_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  password_updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT rb_identity_credentials_identity_unique UNIQUE (identity_id),
  CONSTRAINT rb_identity_credentials_hash_format CHECK (
    password_hash LIKE 'scrypt$v1$%'
  )
);

CREATE INDEX IF NOT EXISTS rb_identity_credentials_identity_idx
  ON rb_identity_credentials(identity_id);

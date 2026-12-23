CREATE TABLE IF NOT EXISTS rb_identity_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE
    CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  device_label TEXT
    CHECK (device_label IS NULL OR char_length(device_label) <= 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  CONSTRAINT rb_identity_sessions_expiry_after_creation
    CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS rb_identity_sessions_identity_active_idx
  ON rb_identity_sessions(identity_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS rb_identity_sessions_expiry_idx
  ON rb_identity_sessions(expires_at);

BEGIN;
CREATE TABLE IF NOT EXISTS rb_identity_recovery_codes (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE CASCADE,
 code_hash CHAR(64) NOT NULL UNIQUE CHECK (code_hash ~ '^[a-f0-9]{64}$'),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 expires_at TIMESTAMPTZ NOT NULL,
 consumed_at TIMESTAMPTZ,
 revoked_at TIMESTAMPTZ,
 CONSTRAINT rb_identity_recovery_expiry CHECK (expires_at > created_at),
 CONSTRAINT rb_identity_recovery_terminal_state CHECK (consumed_at IS NULL OR revoked_at IS NULL)
);
CREATE INDEX IF NOT EXISTS rb_identity_recovery_identity_active_idx
 ON rb_identity_recovery_codes(identity_id, created_at DESC)
 WHERE consumed_at IS NULL AND revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS rb_identity_recovery_expiry_idx ON rb_identity_recovery_codes(expires_at);
COMMENT ON TABLE rb_identity_recovery_codes IS 'Hashed, single-use recovery secrets. Raw codes are shown once and never stored.';
COMMIT;

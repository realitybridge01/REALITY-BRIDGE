BEGIN;

CREATE TABLE IF NOT EXISTS rb_authenticators (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE
    CHECK (credential_id ~ '^[A-Za-z0-9_-]{16,1024}$'),
  public_key BYTEA NOT NULL CHECK (octet_length(public_key) BETWEEN 32 AND 4096),
  sign_count BIGINT NOT NULL DEFAULT 0 CHECK (sign_count >= 0),
  transports TEXT[] NOT NULL DEFAULT '{}',
  device_label TEXT CHECK (device_label IS NULL OR char_length(device_label) <= 120),
  aaguid UUID,
  backed_up BOOLEAN NOT NULL DEFAULT FALSE,
  backup_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  user_verified BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked', 'compromised')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  CONSTRAINT rb_authenticators_revocation_consistency
    CHECK ((status = 'active' AND revoked_at IS NULL) OR
           (status <> 'active' AND revoked_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS rb_authenticators_identity_active_idx
  ON rb_authenticators(identity_id, created_at DESC) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS rb_authenticator_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id UUID REFERENCES rb_identities(id) ON DELETE CASCADE,
  challenge_hash CHAR(64) NOT NULL UNIQUE
    CHECK (challenge_hash ~ '^[a-f0-9]{64}$'),
  purpose TEXT NOT NULL CHECK (purpose IN ('registration', 'authentication')),
  rp_id TEXT NOT NULL CHECK (char_length(rp_id) BETWEEN 1 AND 253),
  expected_origin TEXT NOT NULL CHECK (char_length(expected_origin) BETWEEN 8 AND 512),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at),
  CHECK ((purpose = 'registration' AND identity_id IS NOT NULL) OR purpose = 'authentication')
);

CREATE INDEX IF NOT EXISTS rb_authenticator_challenges_expiry_idx
  ON rb_authenticator_challenges(expires_at);
CREATE INDEX IF NOT EXISTS rb_authenticator_challenges_identity_idx
  ON rb_authenticator_challenges(identity_id, created_at DESC)
  WHERE consumed_at IS NULL;

COMMENT ON TABLE rb_authenticators IS
  'WebAuthn public-key credentials only. Never stores biometric templates or raw biometric data.';
COMMENT ON TABLE rb_authenticator_challenges IS
  'Single-use WebAuthn challenge digests bound to purpose, RP ID, origin and optional identity.';

COMMIT;

BEGIN;

CREATE TABLE IF NOT EXISTS rb_step_up_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES rb_identity_sessions(id) ON DELETE CASCADE,
  operation_code TEXT NOT NULL CHECK (operation_code ~ '^[a-z][a-z0-9_.:-]{2,95}$'),
  resource_binding_hash CHAR(64) NOT NULL CHECK (resource_binding_hash ~ '^[a-f0-9]{64}$'),
  challenge_hash CHAR(64) NOT NULL UNIQUE CHECK (challenge_hash ~ '^[a-f0-9]{64}$'),
  rp_id TEXT NOT NULL,
  expected_origin TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS rb_step_up_challenges_session_idx
  ON rb_step_up_challenges(session_id, created_at DESC);

CREATE TABLE IF NOT EXISTS rb_step_up_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grant_hash CHAR(64) NOT NULL UNIQUE CHECK (grant_hash ~ '^[a-f0-9]{64}$'),
  identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES rb_identity_sessions(id) ON DELETE CASCADE,
  operation_code TEXT NOT NULL CHECK (operation_code ~ '^[a-z][a-z0-9_.:-]{2,95}$'),
  resource_binding_hash CHAR(64) NOT NULL CHECK (resource_binding_hash ~ '^[a-f0-9]{64}$'),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS rb_step_up_grants_session_idx
  ON rb_step_up_grants(session_id, expires_at DESC);

COMMENT ON TABLE rb_step_up_challenges IS
  'Short-lived, single-use WebAuthn challenges bound to one identity session, operation and resource digest.';
COMMENT ON TABLE rb_step_up_grants IS
  'Short-lived, single-use step-up grants. Consume inside the same transaction as the protected operation.';
COMMIT;

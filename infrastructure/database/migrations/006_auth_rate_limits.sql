BEGIN;

CREATE TABLE IF NOT EXISTS rb_auth_rate_limits (
  bucket_hash CHAR(64) PRIMARY KEY CHECK (bucket_hash ~ '^[0-9a-f]{64}$'),
  window_started_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts >= 0),
  blocked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rb_auth_rate_limits_updated_idx
  ON rb_auth_rate_limits(updated_at);

COMMENT ON TABLE rb_auth_rate_limits IS
  'Persistent authentication throttling buckets. Stores only SHA-256 bucket keys, never raw identifiers or IP addresses.';

COMMIT;

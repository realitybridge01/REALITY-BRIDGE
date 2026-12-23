BEGIN;
CREATE TABLE IF NOT EXISTS rb_identity_devices (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE CASCADE,
 device_label TEXT NOT NULL CHECK (char_length(device_label) BETWEEN 1 AND 120),
 platform TEXT NOT NULL CHECK (platform IN ('web','android','ios','desktop','unknown')),
 trust_state TEXT NOT NULL DEFAULT 'unverified' CHECK (trust_state IN ('unverified','trusted','blocked')),
 first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 revoked_at TIMESTAMPTZ,
 created_by_session_id UUID REFERENCES rb_identity_sessions(id) ON DELETE SET NULL,
 CONSTRAINT rb_identity_devices_revocation_consistency CHECK ((trust_state='blocked' AND revoked_at IS NOT NULL) OR (trust_state<>'blocked' AND revoked_at IS NULL))
);
ALTER TABLE rb_identity_sessions ADD COLUMN IF NOT EXISTS device_id UUID REFERENCES rb_identity_devices(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS rb_identity_devices_identity_idx ON rb_identity_devices(identity_id,last_seen_at DESC);
CREATE INDEX IF NOT EXISTS rb_identity_sessions_device_active_idx ON rb_identity_sessions(device_id) WHERE revoked_at IS NULL;
COMMENT ON TABLE rb_identity_devices IS 'Identity-owned device inventory. Client-supplied labels are descriptive, not cryptographic device proof.';
COMMENT ON COLUMN rb_identity_devices.trust_state IS 'Unverified by default. Trust elevation requires a future step-up/device-key verification flow.';
COMMIT;

CREATE TABLE IF NOT EXISTS rb_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role_key TEXT NOT NULL UNIQUE CHECK (role_key ~ '^[a-z][a-z0-9_.:-]{2,63}$'),
  description TEXT NOT NULL DEFAULT '',
  is_assignable BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rb_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  permission_key TEXT NOT NULL UNIQUE CHECK (permission_key ~ '^[a-z][a-z0-9_.:-]{2,95}$'),
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rb_role_permissions (
  role_id UUID NOT NULL REFERENCES rb_roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES rb_permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS rb_identity_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES rb_roles(id) ON DELETE RESTRICT,
  granted_by UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  revoked_by UUID REFERENCES rb_identities(id) ON DELETE RESTRICT,
  CHECK (identity_id <> granted_by),
  CHECK (expires_at IS NULL OR expires_at > granted_at),
  CHECK (revoked_by IS NULL OR revoked_at IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS rb_identity_roles_active_uq
  ON rb_identity_roles(identity_id, role_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS rb_identity_roles_identity_idx
  ON rb_identity_roles(identity_id)
  WHERE revoked_at IS NULL;

-- Safe baseline roles. No identity receives a role automatically.
INSERT INTO rb_roles (role_key, description, is_assignable) VALUES
  ('rb.viewer', 'Read-only platform access', true),
  ('rb.operator', 'Operational access within assigned domains', true),
  ('rb.security_admin', 'Manage delegated role assignments', true),
  ('rb.root', 'Reserved break-glass role; not assignable through application flows', false)
ON CONFLICT (role_key) DO NOTHING;

INSERT INTO rb_permissions (permission_key, description) VALUES
  ('world:read', 'Read world state'),
  ('identity:read', 'Read permitted identity records'),
  ('identity:manage', 'Manage identity lifecycle'),
  ('authorization:role:grant', 'Grant roles within held permission scope'),
  ('authorization:role:revoke', 'Revoke role assignments'),
  ('audit:read', 'Read security audit records')
ON CONFLICT (permission_key) DO NOTHING;

INSERT INTO rb_role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM rb_roles r
JOIN rb_permissions p ON p.permission_key = 'world:read'
WHERE r.role_key = 'rb.viewer'
ON CONFLICT DO NOTHING;

INSERT INTO rb_role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM rb_roles r
JOIN rb_permissions p ON p.permission_key IN ('world:read', 'identity:read')
WHERE r.role_key = 'rb.operator'
ON CONFLICT DO NOTHING;

INSERT INTO rb_role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM rb_roles r
JOIN rb_permissions p ON p.permission_key IN (
  'world:read', 'identity:read', 'authorization:role:grant', 'authorization:role:revoke'
)
WHERE r.role_key = 'rb.security_admin'
ON CONFLICT DO NOTHING;

-- rb.root is deliberately not seeded with grants. Bootstrap must be performed
-- out-of-band by a trusted database operator after deployment.

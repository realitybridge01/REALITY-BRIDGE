# RB-01.3 — Authorization Engine

## Purpose
RB-01.3 evaluates permissions and controls role assignments independently from identity credentials and sessions.

## Model
- RBAC: identities receive roles; roles aggregate permissions.
- Permission keys are explicit, namespaced strings.
- Role assignments record grantor, grant time, optional expiry, and revocation metadata.
- Only active identities can grant roles or receive new role assignments.
- The grantor must hold `authorization:role:grant` and every permission included in the role being delegated.
- Self-grant is prohibited.
- Reserved `rb.root` is non-assignable through application flows and receives no automatic assignment.

## Initial roles
- `rb.viewer`: `world:read`.
- `rb.operator`: `world:read`, `identity:read`.
- `rb.security_admin`: read permissions plus role grant/revoke within the actor's own permission scope.
- `rb.root`: reserved break-glass role; no application-level assignment.

No identity receives a role automatically. A trusted database operator must perform the initial bootstrap out of band, then grant roles through controlled administrative procedures.

## Security boundaries
- Clients cannot submit permission arrays or role definitions as authority.
- Role assignments must refer to roles already defined in the database.
- A grantor cannot delegate permissions it does not hold.
- Identity status is checked before grant and when permissions are listed.
- This module does not yet provide HTTP middleware, resource-level policy evaluation, tenant/region scoping, separation-of-duties constraints, or an audit event pipeline. RB-01.4 will add immutable audit records.

## Database
Migration: `infrastructure/database/migrations/004_authorization.sql`.

## Acceptance checks
- Exact permission matching.
- Deny by default.
- No self-grant.
- No privilege delegation beyond the grantor's current permission set.
- Role grant and revocation retain grantor/revoker provenance.

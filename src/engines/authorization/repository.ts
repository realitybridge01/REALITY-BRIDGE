import { getDatabasePool } from "../../system/database.js";
import { appendAuditEventInTransaction } from "../audit/repository.js";

export async function listIdentityPermissions(identityId: string): Promise<string[]> {
  const result = await getDatabasePool().query<{ permission_key: string }>(
    `SELECT DISTINCT p.permission_key
     FROM rb_identity_roles ir
     JOIN rb_role_permissions rp ON rp.role_id = ir.role_id
     JOIN rb_permissions p ON p.id = rp.permission_id
     JOIN rb_identities i ON i.id = ir.identity_id
     WHERE ir.identity_id = $1
       AND ir.revoked_at IS NULL
       AND i.status = 'active'
       AND (ir.expires_at IS NULL OR ir.expires_at > now())
     ORDER BY p.permission_key`,
    [identityId],
  );
  return result.rows.map((row) => row.permission_key);
}

export async function grantRole(
  actorIdentityId: string,
  targetIdentityId: string,
  roleKey: string,
  expiresAt: Date | null = null,
): Promise<string> {
  if (actorIdentityId === targetIdentityId) {
    throw new Error("authorization_self_grant_forbidden");
  }

  const db = getDatabasePool();
  const client = await db.connect();
  let inTransaction = false;
  try {
    await client.query("BEGIN");
    inTransaction = true;

    const actor = await client.query<{ id: string }>(
      "SELECT id FROM rb_identities WHERE id = $1 AND status = 'active' FOR SHARE",
      [actorIdentityId],
    );
    const target = await client.query<{ id: string }>(
      "SELECT id FROM rb_identities WHERE id = $1 AND status = 'active' FOR SHARE",
      [targetIdentityId],
    );
    if (!actor.rows[0] || !target.rows[0]) throw new Error("authorization_identity_inactive_or_missing");

    const role = await client.query<{ id: string }>(
      "SELECT id FROM rb_roles WHERE role_key = $1 AND is_assignable = true",
      [roleKey],
    );
    const roleId = role.rows[0]?.id;
    if (!roleId) throw new Error("authorization_role_not_assignable");

    const permissions = await client.query<{ permission_key: string }>(
      `SELECT p.permission_key
       FROM rb_role_permissions rp
       JOIN rb_permissions p ON p.id = rp.permission_id
       WHERE rp.role_id = $1`,
      [roleId],
    );
    const required = permissions.rows.map((row) => row.permission_key);
    const activeActor = await client.query(
      "SELECT id FROM rb_identities WHERE id = $1 AND status = 'active'",
      [actorIdentityId],
    );
    if (!activeActor.rows[0]) throw new Error("authorization_identity_inactive_or_missing");
    const actorPermissions = await client.query<{ permission_key: string }>(
      `SELECT DISTINCT p.permission_key
       FROM rb_identity_roles ir
       JOIN rb_role_permissions rp ON rp.role_id = ir.role_id
       JOIN rb_permissions p ON p.id = rp.permission_id
       WHERE ir.identity_id = $1
         AND ir.revoked_at IS NULL
         AND (ir.expires_at IS NULL OR ir.expires_at > now())`,
      [actorIdentityId],
    );
    const held = new Set(actorPermissions.rows.map((row) => row.permission_key));
    if (!held.has("authorization:role:grant")) throw new Error("authorization_permission_denied");
    if (required.some((permission) => !held.has(permission))) {
      throw new Error("authorization_cannot_delegate_unheld_permission");
    }

    await client.query(
      `UPDATE rb_identity_roles
       SET revoked_at = now(), revoked_by = $3
       WHERE identity_id = $1 AND role_id = $2
         AND revoked_at IS NULL AND expires_at IS NOT NULL AND expires_at <= now()`,
      [targetIdentityId, roleId, actorIdentityId],
    );

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO rb_identity_roles (identity_id, role_id, granted_by, expires_at)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [targetIdentityId, roleId, actorIdentityId, expiresAt],
    );
    const id = inserted.rows[0]?.id;
    if (!id) throw new Error("authorization_role_grant_failed");
    await appendAuditEventInTransaction(client, { actorIdentityId, subjectIdentityId: targetIdentityId, eventType: "authorization.role.granted", outcome: "success", source: "authorization-engine", metadata: { roleKey, grantId: id } });
    await client.query("COMMIT");
    inTransaction = false;
    return id;
  } catch (error) {
    if (inTransaction) {
      try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function revokeRoleGrant(
  actorIdentityId: string,
  grantId: string,
): Promise<boolean> {
  const db = getDatabasePool();
  const client = await db.connect();
  let inTransaction = false;
  try {
    await client.query("BEGIN");
    inTransaction = true;
    const actorActive = await client.query("SELECT id FROM rb_identities WHERE id = $1 AND status = 'active'", [actorIdentityId]);
    if (!actorActive.rows[0]) throw new Error("authorization_identity_inactive_or_missing");
    const actorPermissions = await client.query<{ permission_key: string }>(
      `SELECT DISTINCT p.permission_key
       FROM rb_identity_roles ir
       JOIN rb_role_permissions rp ON rp.role_id = ir.role_id
       JOIN rb_permissions p ON p.id = rp.permission_id
       WHERE ir.identity_id = $1
         AND ir.revoked_at IS NULL
         AND (ir.expires_at IS NULL OR ir.expires_at > now())`,
      [actorIdentityId],
    );
    if (!actorPermissions.rows.some((row) => row.permission_key === "authorization:role:revoke")) {
      throw new Error("authorization_permission_denied");
    }
    const update = await client.query<{ identity_id: string; role_key: string }>(
      `UPDATE rb_identity_roles ir
       SET revoked_at = now(), revoked_by = $2
       WHERE ir.id = $1 AND ir.revoked_at IS NULL
       RETURNING ir.identity_id, (SELECT role_key FROM rb_roles WHERE id = ir.role_id) AS role_key`,
      [grantId, actorIdentityId],
    );
    const revoked = update.rows[0];
    if (revoked) await appendAuditEventInTransaction(client, { actorIdentityId, subjectIdentityId: revoked.identity_id, eventType: "authorization.role.revoked", outcome: "success", source: "authorization-engine", metadata: { roleKey: revoked.role_key, grantId } });
    await client.query("COMMIT");
    inTransaction = false;
    return update.rowCount === 1;
  } catch (error) {
    if (inTransaction) {
      try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
    }
    throw error;
  } finally {
    client.release();
  }
}

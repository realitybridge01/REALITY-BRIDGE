import type { QueryResultRow } from "pg";
import { getDatabasePool } from "../../system/database.js";
import { appendAuditEventInTransaction } from "../audit/repository.js";
import type { AvatarRecord, CreateAvatarInput } from "./types.js";

interface Row extends QueryResultRow {
 id: string; identity_id: string; avatar_key: string; display_name: string;
 avatar_kind: AvatarRecord["avatarKind"]; rig_type: AvatarRecord["rigType"];
 lifecycle_state: AvatarRecord["lifecycleState"]; visibility: AvatarRecord["visibility"];
 appearance: Record<string, unknown>; asset_manifest: Record<string, unknown>;
 is_default: boolean; version: number; created_at: Date; updated_at: Date; archived_at: Date | null;
}
const SELECT = `SELECT id, identity_id, avatar_key, display_name, avatar_kind, rig_type,
 lifecycle_state, visibility, appearance, asset_manifest, is_default, version,
 created_at, updated_at, archived_at FROM rb_avatars`;
function map(row: Row): AvatarRecord {
 return { id: row.id, identityId: row.identity_id, avatarKey: row.avatar_key,
  displayName: row.display_name, avatarKind: row.avatar_kind, rigType: row.rig_type,
  lifecycleState: row.lifecycle_state, visibility: row.visibility, appearance: row.appearance,
  assetManifest: row.asset_manifest, isDefault: row.is_default, version: row.version,
  createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString(),
  archivedAt: row.archived_at?.toISOString() ?? null };
}
export async function createAvatar(input: CreateAvatarInput, actorIdentityId: string): Promise<AvatarRecord> {
 const client = await getDatabasePool().connect();
 try {
  await client.query("BEGIN");
  const owner = await client.query("SELECT id FROM rb_identities WHERE id=$1 AND status='active' FOR SHARE", [input.identityId]);
  if (!owner.rows[0]) throw new Error("avatar_owner_inactive_or_missing");
  const result = await client.query<Row>(
   `INSERT INTO rb_avatars (identity_id,avatar_key,display_name,avatar_kind,rig_type,visibility,appearance,asset_manifest,is_default)
    VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9)
    RETURNING id,identity_id,avatar_key,display_name,avatar_kind,rig_type,lifecycle_state,visibility,appearance,asset_manifest,is_default,version,created_at,updated_at,archived_at`,
   [input.identityId,input.avatarKey,input.displayName,input.avatarKind,input.rigType,input.visibility ?? "private",
    JSON.stringify(input.appearance ?? {}),JSON.stringify(input.assetManifest ?? {}),input.isDefault ?? false]);
  const row = result.rows[0]; if (!row) throw new Error("avatar_insert_failed");
  await appendAuditEventInTransaction(client,{actorIdentityId,subjectIdentityId:input.identityId,eventType:"avatar.created",outcome:"success",source:"avatar-engine",metadata:{avatarId:row.id,avatarKind:input.avatarKind,rigType:input.rigType}});
  await client.query("COMMIT"); return map(row);
 } catch(error) { try { await client.query("ROLLBACK"); } catch {} throw error; }
 finally { client.release(); }
}
export async function findAvatarById(id: string): Promise<AvatarRecord | null> {
 const result = await getDatabasePool().query<Row>(SELECT + " WHERE id=$1",[id]);
 return result.rows[0] ? map(result.rows[0]) : null;
}
export async function listAvatarsForIdentity(identityId: string): Promise<AvatarRecord[]> {
 const result = await getDatabasePool().query<Row>(SELECT + " WHERE identity_id=$1 ORDER BY is_default DESC,created_at ASC",[identityId]);
 return result.rows.map(map);
}
export async function setDefaultAvatar(avatarId: string, identityId: string, actorIdentityId: string): Promise<AvatarRecord | null> {
 const client = await getDatabasePool().connect();
 try {
  await client.query("BEGIN");
  const selected = await client.query<Row>(SELECT + " WHERE id=$1 AND identity_id=$2 AND lifecycle_state <> 'archived' FOR UPDATE",[avatarId,identityId]);
  if (!selected.rows[0]) { await client.query("ROLLBACK"); return null; }
  await client.query("UPDATE rb_avatars SET is_default=false WHERE identity_id=$1 AND is_default=true",[identityId]);
  const result = await client.query<Row>(
   `UPDATE rb_avatars SET is_default=true,updated_at=now(),version=version+1 WHERE id=$1
    RETURNING id,identity_id,avatar_key,display_name,avatar_kind,rig_type,lifecycle_state,visibility,appearance,asset_manifest,is_default,version,created_at,updated_at,archived_at`,[avatarId]);
  const row = result.rows[0]; if (!row) throw new Error("avatar_default_update_failed");
  await appendAuditEventInTransaction(client,{actorIdentityId,subjectIdentityId:identityId,eventType:"avatar.default.changed",outcome:"success",source:"avatar-engine",metadata:{avatarId}});
  await client.query("COMMIT"); return map(row);
 } catch(error) { try { await client.query("ROLLBACK"); } catch {} throw error; }
 finally { client.release(); }
}
export async function transitionAvatar(avatarId: string, identityId: string, nextState: "active" | "archived", actorIdentityId: string): Promise<AvatarRecord | null> {
 const client = await getDatabasePool().connect();
 try {
  await client.query("BEGIN");
  const result = await client.query<Row>(
   `UPDATE rb_avatars SET lifecycle_state=$3,
     archived_at=CASE WHEN $3='archived' THEN now() ELSE NULL END,
     is_default=CASE WHEN $3='archived' THEN false ELSE is_default END,
     updated_at=now(),version=version+1
    WHERE id=$1 AND identity_id=$2
      AND (($3='active' AND lifecycle_state='draft') OR ($3='archived' AND lifecycle_state <> 'archived'))
    RETURNING id,identity_id,avatar_key,display_name,avatar_kind,rig_type,lifecycle_state,visibility,appearance,asset_manifest,is_default,version,created_at,updated_at,archived_at`,
   [avatarId,identityId,nextState]);
  const row = result.rows[0]; if (!row) { await client.query("ROLLBACK"); return null; }
  await appendAuditEventInTransaction(client,{actorIdentityId,subjectIdentityId:identityId,eventType:nextState==="active"?"avatar.activated":"avatar.archived",outcome:"success",source:"avatar-engine",metadata:{avatarId}});
  await client.query("COMMIT"); return map(row);
 } catch(error) { try { await client.query("ROLLBACK"); } catch {} throw error; }
 finally { client.release(); }
}
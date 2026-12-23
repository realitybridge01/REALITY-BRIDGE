import type { AvatarRecord } from "./types.js";
import { getDatabasePool } from "../../system/database.js";
import { appendAuditEventInTransaction } from "../audit/repository.js";

export async function updateAvatarProfile(input:{
 avatarId:string;identityId:string;actorIdentityId:string;expectedVersion:number;
 displayName?:string;visibility?:"private"|"unlisted"|"public";
 appearance?:Record<string,unknown>;assetManifest?:Record<string,unknown>;
}):Promise<AvatarRecord|null>{
 if(!Number.isSafeInteger(input.expectedVersion)||input.expectedVersion<1) throw new Error("avatar_version_invalid");
 if(input.displayName!==undefined&&(typeof input.displayName!=="string"||input.displayName.trim().length<1||input.displayName.trim().length>80)) throw new Error("avatar_display_name_invalid");
 if(input.appearance!==undefined&&(!input.appearance||typeof input.appearance!=="object"||Array.isArray(input.appearance))) throw new Error("avatar_appearance_invalid");
 if(input.assetManifest!==undefined&&(!input.assetManifest||typeof input.assetManifest!=="object"||Array.isArray(input.assetManifest))) throw new Error("avatar_asset_manifest_invalid");
 const db=await getDatabasePool().connect();
 try{
  await db.query("BEGIN");
  const before=await db.query<any>(`SELECT * FROM rb_avatars WHERE id=$1 AND identity_id=$2 FOR UPDATE`,[input.avatarId,input.identityId]);
  const old=before.rows[0];
  if(!old||old.lifecycle_state==="archived"){await db.query("ROLLBACK");return null;}
  if(old.version!==input.expectedVersion) throw new Error("avatar_version_conflict");
  const result=await db.query<any>(`UPDATE rb_avatars SET
    display_name=COALESCE($3,display_name),visibility=COALESCE($4,visibility),
    appearance=COALESCE($5::jsonb,appearance),asset_manifest=COALESCE($6::jsonb,asset_manifest),
    version=version+1,updated_at=now()
    WHERE id=$1 AND identity_id=$2 AND version=$7
    RETURNING *`,[input.avatarId,input.identityId,input.displayName?.trim()??null,input.visibility??null,
      input.appearance?JSON.stringify(input.appearance):null,input.assetManifest?JSON.stringify(input.assetManifest):null,input.expectedVersion]);
  const row=result.rows[0]; if(!row) throw new Error("avatar_version_conflict");
  await db.query(`INSERT INTO rb_avatar_revisions
   (avatar_id,version,display_name,visibility,appearance,asset_manifest,actor_identity_id)
   VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)`,
   [old.id,old.version,old.display_name,old.visibility,JSON.stringify(old.appearance),JSON.stringify(old.asset_manifest),input.actorIdentityId]);
  await appendAuditEventInTransaction(db,{actorIdentityId:input.actorIdentityId,subjectIdentityId:input.identityId,
   eventType:"avatar.profile.updated",outcome:"success",source:"avatar-engine",
   metadata:{avatarId:input.avatarId,fromVersion:old.version,toVersion:row.version}});
  await db.query("COMMIT");
  return {id:row.id,identityId:row.identity_id,avatarKey:row.avatar_key,displayName:row.display_name,
   avatarKind:row.avatar_kind,rigType:row.rig_type,lifecycleState:row.lifecycle_state,visibility:row.visibility,
   appearance:row.appearance,assetManifest:row.asset_manifest,isDefault:row.is_default,version:row.version,
   createdAt:row.created_at.toISOString(),updatedAt:row.updated_at.toISOString(),archivedAt:row.archived_at?.toISOString()??null};
 }catch(e){try{await db.query("ROLLBACK");}catch{}throw e;}finally{db.release();}
}

export async function listAvatarRevisions(avatarId:string,identityId:string){
 const result=await getDatabasePool().query(`SELECT r.id,r.version,r.display_name,r.visibility,r.appearance,r.asset_manifest,
  r.actor_identity_id,r.created_at FROM rb_avatar_revisions r JOIN rb_avatars a ON a.id=r.avatar_id
  WHERE r.avatar_id=$1 AND a.identity_id=$2 ORDER BY r.version DESC LIMIT 100`,[avatarId,identityId]);
 return result.rows;
}

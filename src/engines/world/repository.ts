import type {QueryResultRow} from "pg";
import {getDatabasePool} from "../../system/database.js";
import {appendAuditEventInTransaction} from "../audit/repository.js";
import type {CreateWorldInput,WorldRecord} from "./types.js";
import {buildArticulatedBodyPose} from "../spatial/dynamics.js";
interface Row extends QueryResultRow{id:string;world_key:string;name:string;description:string;world_kind:WorldRecord["worldKind"];lifecycle_state:WorldRecord["lifecycleState"];visibility:string;coordinate_system:string;spatial_config:Record<string,unknown>;simulation_config:Record<string,unknown>;owner_identity_id:string;version:number;created_at:Date;updated_at:Date;published_at:Date|null;}
const SELECT=`SELECT id,world_key,name,description,world_kind,lifecycle_state,visibility,coordinate_system,spatial_config,simulation_config,owner_identity_id,version,created_at,updated_at,published_at FROM rb_worlds`;
const map=(r:Row):WorldRecord=>({id:r.id,worldKey:r.world_key,name:r.name,description:r.description,worldKind:r.world_kind,lifecycleState:r.lifecycle_state,visibility:r.visibility,coordinateSystem:r.coordinate_system,spatialConfig:r.spatial_config,simulationConfig:r.simulation_config,ownerIdentityId:r.owner_identity_id,version:r.version,createdAt:r.created_at.toISOString(),updatedAt:r.updated_at.toISOString(),publishedAt:r.published_at?.toISOString()??null});
export async function createWorld(input:CreateWorldInput,ownerIdentityId:string):Promise<WorldRecord>{
 const db=await getDatabasePool().connect();try{await db.query("BEGIN");
 const owner=await db.query("SELECT id FROM rb_identities WHERE id=$1 AND status='active' FOR SHARE",[ownerIdentityId]);if(!owner.rows[0])throw new Error("active_world_owner_required");
 const q=await db.query<Row>(`INSERT INTO rb_worlds(world_key,name,description,world_kind,visibility,coordinate_system,spatial_config,simulation_config,owner_identity_id)
 VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9) RETURNING *`,[input.worldKey,input.name,input.description??"",input.worldKind,input.visibility??"public",input.coordinateSystem??"local-meters",JSON.stringify(input.spatialConfig??{}),JSON.stringify(input.simulationConfig??{}),ownerIdentityId]);
 const row=q.rows[0];if(!row)throw new Error("world_create_failed");
 await appendAuditEventInTransaction(db,{actorIdentityId:ownerIdentityId,subjectIdentityId:ownerIdentityId,eventType:"world.created",outcome:"success",source:"world-engine",metadata:{worldId:row.id,worldKey:row.world_key}});
 await db.query("COMMIT");return map(row);
 }catch(e){try{await db.query("ROLLBACK");}catch{}throw e;}finally{db.release();}}
export async function getWorld(worldId:string,identityId?:string):Promise<WorldRecord|null>{
 const q=await getDatabasePool().query<Row>(SELECT+` WHERE id=$1 AND (visibility='public' OR owner_identity_id=$2) AND lifecycle_state<>'archived'`,[worldId,identityId??null]);return q.rows[0]?map(q.rows[0]):null;
}
export async function listDiscoverableWorlds(identityId:string,limit=50):Promise<WorldRecord[]>{
 const q=await getDatabasePool().query<Row>(SELECT+` WHERE lifecycle_state='published' AND (visibility='public' OR owner_identity_id=$1) ORDER BY updated_at DESC LIMIT $2`,[identityId,Math.min(Math.max(limit,1),100)]);return q.rows.map(map);
}
export async function transitionWorld(worldId:string,ownerIdentityId:string,next:"published"|"maintenance"|"archived",expectedVersion:number):Promise<WorldRecord|null>{
 const db=await getDatabasePool().connect();try{await db.query("BEGIN");
 const q=await db.query<Row>(`UPDATE rb_worlds SET lifecycle_state=$3,version=version+1,updated_at=now(),
 published_at=CASE WHEN $3='published' THEN COALESCE(published_at,now()) ELSE published_at END,
 archived_at=CASE WHEN $3='archived' THEN now() ELSE NULL END
 WHERE id=$1 AND owner_identity_id=$2 AND version=$4 AND
 (($3='published' AND lifecycle_state='draft') OR ($3='maintenance' AND lifecycle_state='published') OR ($3='published' AND lifecycle_state='maintenance') OR ($3='archived' AND lifecycle_state<>'archived'))
 RETURNING *`,[worldId,ownerIdentityId,next,expectedVersion]);
 const row=q.rows[0];if(!row){await db.query("ROLLBACK");return null;}
 await appendAuditEventInTransaction(db,{actorIdentityId:ownerIdentityId,subjectIdentityId:ownerIdentityId,eventType:"world."+next,outcome:"success",source:"world-engine",metadata:{worldId,version:row.version}});
 await db.query("COMMIT");return map(row);
 }catch(e){try{await db.query("ROLLBACK");}catch{}throw e;}finally{db.release();}}
export async function createWorldInstance(worldId:string,ownerIdentityId:string,instanceKey:string,capacity=100,regionId:string|null=null){
 if(!Number.isFinite(capacity)||!Number.isInteger(capacity)||capacity<1||capacity>10000)throw new Error("instance_capacity_invalid");
 const q=await getDatabasePool().query(`INSERT INTO rb_world_instances(world_id,instance_key,capacity,region_id)
 SELECT w.id,$3,$4,$5 FROM rb_worlds w WHERE w.id=$1 AND w.owner_identity_id=$2 AND w.lifecycle_state='published'
 AND ($5::uuid IS NULL OR EXISTS(SELECT 1 FROM rb_world_regions r WHERE r.id=$5 AND r.world_id=w.id))
 RETURNING id,world_id,instance_key,lifecycle_state,capacity,current_population,region_id,started_at,heartbeat_at`,
 [worldId,ownerIdentityId,instanceKey,capacity,regionId]);
 if(!q.rows[0])throw new Error("published_world_required_or_not_owned");return q.rows[0];
}

export async function listWorldInstances(worldId:string,identityId:string){
 const q=await getDatabasePool().query(`SELECT i.id,i.world_id,i.instance_key,i.lifecycle_state,i.capacity,i.current_population,
  i.region_id,i.started_at,i.heartbeat_at
  FROM rb_world_instances i JOIN rb_worlds w ON w.id=i.world_id
  WHERE i.world_id=$1 AND i.lifecycle_state='running'
  AND (w.visibility='public' OR w.owner_identity_id=$2
    OR EXISTS(SELECT 1 FROM rb_world_memberships m WHERE m.world_id=w.id AND m.identity_id=$2 AND m.membership_state='active'))
  ORDER BY i.started_at ASC LIMIT 100`,[worldId,identityId]);
 return q.rows;
}

export async function enterWorld(worldId:string,identityId:string,instanceId:string,avatarId:string){
 const db=await getDatabasePool().connect();try{await db.query("BEGIN");
 const identity=await db.query("SELECT identity_type,status FROM rb_identities WHERE id=$1 FOR UPDATE",[identityId]);
 if(identity.rows[0]?.status!=="active")throw new Error("active_identity_required");
 const avatar=await db.query("SELECT id FROM rb_avatars WHERE id=$1 AND identity_id=$2 AND lifecycle_state='active'",[avatarId,identityId]);
 if(!avatar.rows[0])throw new Error("active_owned_avatar_required");
 const instance=await db.query(`SELECT id,world_id,capacity,current_population FROM rb_world_instances WHERE id=$1 AND world_id=$2 AND lifecycle_state='running' FOR UPDATE`,[instanceId,worldId]);
 const slot=instance.rows[0];if(!slot||Number(slot.current_population)>=Number(slot.capacity))throw new Error("world_instance_unavailable");
 const world=await db.query("SELECT id FROM rb_worlds WHERE id=$1 AND lifecycle_state='published' AND (visibility='public' OR owner_identity_id=$2)",[worldId,identityId]);
 if(!world.rows[0])throw new Error("world_not_available");
 const prior=await db.query("SELECT id FROM rb_world_memberships WHERE world_id=$1 AND identity_id=$2 AND membership_state='active' FOR UPDATE",[worldId,identityId]);
 if(prior.rows[0])throw new Error("already_in_world");
 const inserted=await db.query(`INSERT INTO rb_world_memberships(world_id,instance_id,identity_id,avatar_id)
 VALUES($1,$2,$3,$4) RETURNING id,world_id,instance_id,identity_id,avatar_id,membership_state,
 jsonb_build_object('x',spatial_x,'y',spatial_y,'z',spatial_z) AS position,
 jsonb_build_object('x',rotation_x,'y',rotation_y,'z',rotation_z,'w',rotation_w) AS rotation,
 movement_sequence, presence_mode, joined_at,last_seen_at`,[worldId,instanceId,identityId,avatarId]);
 await db.query("UPDATE rb_world_instances SET current_population=current_population+1 WHERE id=$1",[instanceId]);
 await db.query("INSERT INTO rb_world_state_events(world_id,instance_id,identity_id,event_type,payload) VALUES($1,$2,$3,'world.member.entered',$4::jsonb)",[worldId,instanceId,identityId,JSON.stringify({membershipId:inserted.rows[0].id,avatarId})]);
 await appendAuditEventInTransaction(db,{actorIdentityId:identityId,subjectIdentityId:identityId,eventType:"world.member.entered",outcome:"success",source:"world-engine",metadata:{worldId,instanceId,avatarId}});
 await db.query("COMMIT");return inserted.rows[0];
 }catch(e){try{await db.query("ROLLBACK");}catch{}throw e;}finally{db.release();}}
export async function leaveWorld(worldId:string,identityId:string){
 const db=await getDatabasePool().connect();try{await db.query("BEGIN");
 const q=await db.query(`UPDATE rb_world_memberships SET membership_state='left',left_at=now(),last_seen_at=now()
 WHERE world_id=$1 AND identity_id=$2 AND membership_state='active' RETURNING id,instance_id`,[worldId,identityId]);
 const row=q.rows[0];if(!row){await db.query("ROLLBACK");return false;}
 await db.query("UPDATE rb_world_instances SET current_population=GREATEST(0,current_population-1) WHERE id=$1",[row.instance_id]);
 await db.query("INSERT INTO rb_world_state_events(world_id,instance_id,identity_id,event_type,payload) VALUES($1,$2,$3,'world.member.left',$4::jsonb)",[worldId,row.instance_id,identityId,JSON.stringify({membershipId:row.id})]);
 await appendAuditEventInTransaction(db,{actorIdentityId:identityId,subjectIdentityId:identityId,eventType:"world.member.left",outcome:"success",source:"world-engine",metadata:{worldId,instanceId:row.instance_id}});
 await db.query("COMMIT");return true;
 }catch(e){try{await db.query("ROLLBACK");}catch{}throw e;}finally{db.release();}}
export async function getWorldPresence(worldId:string,identityId:string){
 const q=await getDatabasePool().query(`SELECT m.avatar_id,a.display_name AS avatar_name,m.instance_id,
 CASE WHEN m.presence_mode='physical' THEN 'physical_unverified' ELSE 'virtual' END AS presence_label,
 CASE WHEN m.presence_mode='remote' THEN jsonb_build_object(
 'x',round(m.spatial_x::numeric/2)*2,'y',round(m.spatial_y::numeric/2)*2,'z',round(m.spatial_z::numeric/2)*2
 ) ELSE NULL END AS position,
 m.motion_state,m.movement_sequence,m.rotation_x,m.rotation_y,m.rotation_z,m.rotation_w,m.spatial_x,m.spatial_y,m.spatial_updated_at,
 COALESCE(s.body_state,'standing') AS body_state,COALESCE(s.balance,1) AS body_balance,
 jsonb_build_object('x',COALESCE(s.impulse_x,0),'y',COALESCE(s.impulse_y,0)) AS body_impulse,
 CASE WHEN s.state_until IS NULL THEN 0 ELSE GREATEST(0,(extract(epoch FROM (s.state_until-now()))*1000)::int) END AS body_state_duration_ms
 FROM rb_world_memberships m
 LEFT JOIN rb_avatars a ON a.id=m.avatar_id
 LEFT JOIN rb_spatial_body_states s ON s.membership_id=m.id
 WHERE m.world_id=$1 AND m.membership_state='active'
 AND m.instance_id IN (SELECT own.instance_id FROM rb_world_memberships own
   WHERE own.world_id=$1 AND own.identity_id=$2 AND own.membership_state='active')
 ORDER BY m.last_seen_at DESC LIMIT 100`,[worldId,identityId]);
 return q.rows.map((row:any)=>{
  if(row.presence_label!=="virtual")return {...row,body_pose:null};
  const state=["standing","staggering","fallen","recovering"].includes(row.body_state)?row.body_state:"standing";
  const impulse={x:Number(row.body_impulse?.x)||0,y:Number(row.body_impulse?.y)||0};
  const yaw=Math.atan2(2*(Number(row.rotation_w)*Number(row.rotation_z)+Number(row.rotation_x)*Number(row.rotation_y)),1-2*(Number(row.rotation_y)**2+Number(row.rotation_z)**2));
  return {...row,body_pose:buildArticulatedBodyPose({state,balance:Math.max(0,Math.min(1,Number(row.body_balance)||0)),impulseWorld:impulse,yawRadians:yaw,rootPosition:{x:Number(row.spatial_x),y:Number(row.spatial_y)}})};
 });
}


import type {QueryResultRow} from "pg";
import {getDatabasePool} from "../../system/database.js";
import {appendAuditEventInTransaction} from "../audit/repository.js";
import {type PresenceMode,type SpatialUpdateInput} from "./types.js";
import {projectWgs84ToLocalMeters,pointInLocalPolygon,validateLocalPolygon} from "./geospatial.js";
import {resolveBodyCollisions,COLLISION_BROADPHASE_RADIUS_METERS,COLLISION_BROADPHASE_VERTICAL_METERS,type StaticCollisionObstacle,type StaticCollisionPolygon,type StaticCollisionWall} from "./physics.js";
import {calculateBodyBalanceResponse,constrainBodyLocomotion,assertRemoteMovementEnvelope} from "./balance.js";
import {evaluateContactBodyStability,buildArticulatedBodyPose} from "./dynamics.js";
interface MembershipRow extends QueryResultRow{id:string;world_id:string;instance_id:string;identity_id:string;avatar_id:string|null;presence_mode:PresenceMode;spatial_x:number;spatial_y:number;spatial_z:number;rotation_x:number;rotation_y:number;rotation_z:number;rotation_w:number;movement_sequence:string|number;motion_state:string;position_accuracy_m:number|null;spatial_updated_at:Date;}
const fields=`id,world_id,instance_id,identity_id,avatar_id,presence_mode,spatial_x,spatial_y,spatial_z,rotation_x,rotation_y,rotation_z,rotation_w,movement_sequence,motion_state,position_accuracy_m,spatial_updated_at`;
function map(r:MembershipRow){return{id:r.id,worldId:r.world_id,instanceId:r.instance_id,identityId:r.identity_id,avatarId:r.avatar_id,presenceMode:r.presence_mode,position:{x:Number(r.spatial_x),y:Number(r.spatial_y),z:Number(r.spatial_z)},rotation:{x:Number(r.rotation_x),y:Number(r.rotation_y),z:Number(r.rotation_z),w:Number(r.rotation_w)},movementSequence:Number(r.movement_sequence),motionState:r.motion_state,updatedAt:r.spatial_updated_at.toISOString()};}
export async function claimSpatialControl(worldId:string,identityId:string,sessionId:string,mode:PresenceMode){
 const db=await getDatabasePool().connect();try{await db.query("BEGIN");
 const membership=await db.query<MembershipRow>(`SELECT ${fields} FROM rb_world_memberships WHERE world_id=$1 AND identity_id=$2 AND membership_state='active' FOR UPDATE`,[worldId,identityId]);
 const m=membership.rows[0];if(!m)throw new Error("active_world_membership_required");
 const session=await db.query("SELECT id FROM rb_identity_sessions WHERE id=$1 AND identity_id=$2 AND revoked_at IS NULL AND expires_at>now() FOR SHARE",[sessionId,identityId]);
 if(!session.rows[0])throw new Error("active_session_required");
 const lease=await db.query(`SELECT session_id,expires_at FROM rb_spatial_control_leases WHERE membership_id=$1 FOR UPDATE`,[m.id]);
 const current=lease.rows[0];
 if(current&&new Date(current.expires_at).getTime()>Date.now()&&current.session_id!==sessionId)throw new Error("spatial_control_held_by_another_session");
 await db.query(`INSERT INTO rb_spatial_control_leases(membership_id,identity_id,session_id,control_mode,issued_at,expires_at)
 VALUES($1,$2,$3,$4,now(),now()+interval '90 seconds')
 ON CONFLICT(membership_id) DO UPDATE SET identity_id=EXCLUDED.identity_id,session_id=EXCLUDED.session_id,
 control_mode=EXCLUDED.control_mode,issued_at=now(),expires_at=now()+interval '90 seconds'`,[m.id,identityId,sessionId,mode]);
 await db.query("UPDATE rb_world_memberships SET presence_mode=$2 WHERE id=$1",[m.id,mode]);
 await db.query("INSERT INTO rb_spatial_events(world_id,membership_id,identity_id,event_type,payload) VALUES($1,$2,$3,'control.claimed',$4::jsonb)",[worldId,m.id,identityId,JSON.stringify({mode,sessionId})]);
 await appendAuditEventInTransaction(db,{actorIdentityId:identityId,subjectIdentityId:identityId,eventType:"spatial.control.claimed",outcome:"success",source:"spatial-engine",metadata:{worldId,membershipId:m.id,mode}});
 await db.query("COMMIT");return{membershipId:m.id,mode,leaseSeconds:90,expiresAt:new Date(Date.now()+90000).toISOString()};
 }catch(e){try{await db.query("ROLLBACK");}catch{}throw e;}finally{db.release();}}
export async function updateSpatialPresence(worldId:string,identityId:string,sessionId:string,input:SpatialUpdateInput){
 const db=await getDatabasePool().connect();try{await db.query("BEGIN");
 // Acquire the world simulation lock before row locks to avoid reciprocal-movement deadlocks.
 await db.query("SELECT pg_advisory_xact_lock(hashtext($1))",[worldId]);
 const q=await db.query<MembershipRow>(`SELECT ${fields} FROM rb_world_memberships WHERE world_id=$1 AND identity_id=$2 AND membership_state='active' FOR UPDATE`,[worldId,identityId]);
 const m=q.rows[0];if(!m)throw new Error("active_world_membership_required");

 const lease=await db.query(`SELECT control_mode,expires_at FROM rb_spatial_control_leases WHERE membership_id=$1 AND identity_id=$2 AND session_id=$3 FOR UPDATE`,[m.id,identityId,sessionId]);
 const l=lease.rows[0];if(!l||new Date(l.expires_at).getTime()<=Date.now()||l.control_mode!==input.mode)throw new Error("spatial_control_lease_required");
 if(Number(m.movement_sequence)!==input.expectedSequence)throw new Error("spatial_version_conflict");
 let x=Number(m.spatial_x),y=Number(m.spatial_y),z=Number(m.spatial_z),accuracy:number|null=null,motionState=input.motionState??"unknown";
 let bodyContacts:Array<{otherMembershipId:string;kind:"shoulder_brush"|"body_collision";normal:{x:number;y:number};penetration:number;displacedPosition?:{x:number;y:number;z:number};displacedMovementSequence?:number}>=[];
 if(input.mode==="remote"){
  if(!input.position)throw new Error("position_required");
  const bodyState=await db.query<{body_state:"standing"|"staggering"|"fallen"|"recovering";support_anchors:unknown;state_until:Date|null}>("SELECT body_state,support_anchors,state_until FROM rb_spatial_body_states WHERE membership_id=$1 FOR UPDATE",[m.id]);
  const limited=constrainBodyLocomotion(bodyState.rows[0]?.body_state??"standing",{x:Number(m.spatial_x),y:Number(m.spatial_y),z:Number(m.spatial_z)},input.position,motionState);
  x=limited.position.x;y=limited.position.y;z=limited.position.z;motionState=limited.motionState;
  assertRemoteMovementEnvelope(
   {x:Number(m.spatial_x),y:Number(m.spatial_y),z:Number(m.spatial_z)},
   {x,y,z},motionState,m.spatial_updated_at,
  );
  if(m.presence_mode==="physical")throw new Error("physical_presence_cannot_be_remote_moved");
  // Serialize collision resolution per world instance. This prevents two
  // simultaneous movement requests from passing through the same body.
  const bodies=await db.query<{id:string;identity_id:string;spatial_x:number;spatial_y:number;spatial_z:number;rotation_x:number;rotation_y:number;rotation_z:number;rotation_w:number;motion_state:string}>(
   `SELECT id,identity_id,spatial_x,spatial_y,spatial_z,rotation_x,rotation_y,rotation_z,rotation_w,motion_state FROM rb_world_memberships
    WHERE world_id=$1 AND instance_id=$2 AND membership_state='active' AND presence_mode='remote' AND id<>$3
      AND spatial_x BETWEEN $4 - ${COLLISION_BROADPHASE_RADIUS_METERS} AND $4 + ${COLLISION_BROADPHASE_RADIUS_METERS}
      AND spatial_y BETWEEN $5 - ${COLLISION_BROADPHASE_RADIUS_METERS} AND $5 + ${COLLISION_BROADPHASE_RADIUS_METERS}
      AND abs(spatial_z - $6) < ${COLLISION_BROADPHASE_VERTICAL_METERS}
    ORDER BY id LIMIT 257 FOR UPDATE`,[worldId,m.instance_id,m.id,x,y,z]);
  const obstacleRows=await db.query<{id:string;spatial_x:number;spatial_y:number;spatial_z:number;radius_m:number;min_z:number;max_z:number}>(
   `SELECT id,spatial_x,spatial_y,spatial_z,radius_m,min_z,max_z FROM rb_spatial_static_obstacles
    WHERE world_id=$1 AND instance_id=$2 AND lifecycle_state='active'
      AND spatial_x BETWEEN $3 - 101.68 AND $3 + 101.68
      AND spatial_y BETWEEN $4 - 101.68 AND $4 + 101.68
      AND min_z < $5 + ${COLLISION_BROADPHASE_VERTICAL_METERS}
      AND max_z > $5 - ${COLLISION_BROADPHASE_VERTICAL_METERS}
    ORDER BY id LIMIT 513`,[worldId,m.instance_id,x,y,z]);
  if(obstacleRows.rows.length>512)throw new Error("spatial_obstacle_candidate_limit_exceeded");
  const obstacles:StaticCollisionObstacle[]=obstacleRows.rows.map(obstacle=>({
   id:obstacle.id,position:{x:Number(obstacle.spatial_x),y:Number(obstacle.spatial_y),z:Number(obstacle.spatial_z)},
   radius:Number(obstacle.radius_m),minZ:Number(obstacle.min_z),maxZ:Number(obstacle.max_z),
  }));
  const polygonRows=await db.query<{id:string;vertices:unknown;min_z:number;max_z:number}>(
   `SELECT id,vertices,min_z,max_z FROM rb_spatial_static_polygons
    WHERE world_id=$1 AND instance_id=$2 AND lifecycle_state='active'
      AND max_x >= LEAST($3,$4)-0.395 AND min_x <= GREATEST($3,$4)+0.395
      AND max_y >= LEAST($5,$6)-0.395 AND min_y <= GREATEST($5,$6)+0.395
      AND min_z < $7 + ${COLLISION_BROADPHASE_VERTICAL_METERS}
      AND max_z > $7 - ${COLLISION_BROADPHASE_VERTICAL_METERS}
    ORDER BY id LIMIT 257`,[worldId,m.instance_id,Number(m.spatial_x),x,Number(m.spatial_y),y,z]);
  if(polygonRows.rows.length>256)throw new Error("spatial_polygon_candidate_limit_exceeded");
  const polygons=polygonRows.rows.map(polygon=>{
   if(!Array.isArray(polygon.vertices))throw new Error("spatial_polygon_geometry_invalid");
   return{id:polygon.id,minZ:Number(polygon.min_z),maxZ:Number(polygon.max_z),
    vertices:polygon.vertices.map((point:unknown)=>{
     if(!point||typeof point!=="object"||Array.isArray(point))throw new Error("spatial_polygon_geometry_invalid");
     const value=point as Record<string,unknown>;
     if(typeof value.x!=="number"||typeof value.y!=="number")throw new Error("spatial_polygon_geometry_invalid");
     return{x:value.x,y:value.y};
    })};
  });
  const wallRows=await db.query<{id:string;start_x:number;start_y:number;end_x:number;end_y:number;thickness_m:number;min_z:number;max_z:number;openings:unknown}>(
   `SELECT id,start_x,start_y,end_x,end_y,thickness_m,min_z,max_z,openings FROM rb_spatial_walls
    WHERE world_id=$1 AND instance_id=$2 AND lifecycle_state='active'
      AND GREATEST(start_x,end_x) >= LEAST($3,$4)-1.5 AND LEAST(start_x,end_x) <= GREATEST($3,$4)+1.5
      AND GREATEST(start_y,end_y) >= LEAST($5,$6)-1.5 AND LEAST(start_y,end_y) <= GREATEST($5,$6)+1.5
      AND min_z < $7 + ${COLLISION_BROADPHASE_VERTICAL_METERS}
      AND max_z > $7 - ${COLLISION_BROADPHASE_VERTICAL_METERS}
    ORDER BY id LIMIT 257`,[worldId,m.instance_id,Number(m.spatial_x),x,Number(m.spatial_y),y,z]);
  if(wallRows.rows.length>256)throw new Error("spatial_wall_candidate_limit_exceeded");
  const walls:StaticCollisionWall[]=wallRows.rows.map(wall=>{
   if(!Array.isArray(wall.openings))throw new Error("spatial_wall_geometry_invalid");
   return{id:wall.id,start:{x:Number(wall.start_x),y:Number(wall.start_y)},end:{x:Number(wall.end_x),y:Number(wall.end_y)},
    thickness:Number(wall.thickness_m),minZ:Number(wall.min_z),maxZ:Number(wall.max_z),
    openings:wall.openings.map((opening:unknown)=>{
     if(!opening||typeof opening!=="object"||Array.isArray(opening))throw new Error("spatial_wall_geometry_invalid");
     const value=opening as Record<string,unknown>;
     if(typeof value.start!=="number"||typeof value.end!=="number"||(value.state!=="open"&&value.state!=="closed"))throw new Error("spatial_wall_geometry_invalid");
     return{start:value.start,end:value.end,state:value.state};
    })};
  });
  const resolved=resolveBodyCollisions(
   {x:Number(m.spatial_x),y:Number(m.spatial_y),z:Number(m.spatial_z)},
   {x,y,z},
   bodies.rows.map(body=>({id:body.id,position:{x:Number(body.spatial_x),y:Number(body.spatial_y),z:Number(body.spatial_z)}})),
   m.id,
   obstacles,
   polygons,
   walls,
  );
  x=resolved.position.x;y=resolved.position.y;z=resolved.position.z;bodyContacts=resolved.contacts;
  for(const displacement of resolved.displacements){
   const target=bodies.rows.find(body=>body.id===displacement.otherMembershipId);
   if(!target)continue;
   const displaced=await db.query<MembershipRow>(`UPDATE rb_world_memberships
    SET spatial_x=$2,spatial_y=$3,movement_sequence=movement_sequence+1,spatial_updated_at=now(),last_seen_at=now()
    WHERE id=$1 AND membership_state='active' AND presence_mode='remote'
    RETURNING ${fields}`,[target.id,displacement.to.x,displacement.to.y]);
   if(!displaced.rows[0])continue;
   const contact=bodyContacts.find(item=>item.otherMembershipId===target.id);
   if(contact){contact.displacedPosition=displacement.to;contact.displacedMovementSequence=Number(displaced.rows[0].movement_sequence);}
   await db.query(
    "INSERT INTO rb_spatial_events(world_id,membership_id,identity_id,event_type,payload) VALUES($1,$2,$3,'body.displaced',$4::jsonb)",
    [worldId,target.id,target.identity_id,JSON.stringify({cause:"body.contact",byMembershipId:m.id,distanceMeters:displacement.distance,from:displacement.from,to:displacement.to,sequence:Number(displaced.rows[0].movement_sequence)})],
   );
   await appendAuditEventInTransaction(db,{actorIdentityId:identityId,subjectIdentityId:target.identity_id,eventType:"spatial.body.displaced",outcome:"success",source:"spatial-engine",metadata:{worldId,actorMembershipId:m.id,targetMembershipId:target.id,distanceMeters:displacement.distance}});
  }
  for(const contact of resolved.contacts){
   const approach=Math.max(0,(input.position!.x-Number(m.spatial_x))*contact.normal.x+(input.position!.y-Number(m.spatial_y))*contact.normal.y);
   const actorBase=calculateBodyBalanceResponse(contact.penetration,approach,contact.normal);
   const actorElapsed=Math.max(0.05,Math.min(1,(Date.now()-new Date(m.spatial_updated_at).getTime())/1000));
   const actorVelocity={x:Math.max(-4,Math.min(4,(input.position!.x-Number(m.spatial_x))/actorElapsed)),y:Math.max(-4,Math.min(4,(input.position!.y-Number(m.spatial_y))/actorElapsed))};
   const yawOf=(body:{rotation_x:number;rotation_y:number;rotation_z:number;rotation_w:number})=>Math.atan2(2*(Number(body.rotation_w)*Number(body.rotation_z)+Number(body.rotation_x)*Number(body.rotation_y)),1-2*(Number(body.rotation_y)**2+Number(body.rotation_z)**2));
   const actorYaw=yawOf(m);
   const impulseScale=48.75;
   const actorImpulse={x:actorBase.impulse.x*impulseScale,y:actorBase.impulse.y*impulseScale};
   const actorStability=evaluateContactBodyStability({
    velocityWorld:actorVelocity,impulseWorld:actorImpulse,yawRadians:actorYaw,
    motionState:motionState==="running"?"running":motionState==="walking"?"walking":"stationary",
    baseState:actorBase.state,baseBalance:actorBase.balance,baseDurationMs:actorBase.durationMs,
   });
   const target=bodies.rows.find(body=>body.id===contact.otherMembershipId);
   const targetBodyState=target?await db.query<{body_state:"standing"|"staggering"|"fallen"|"recovering";support_anchors:unknown;state_until:Date|null}>("SELECT body_state,support_anchors,state_until FROM rb_spatial_body_states WHERE membership_id=$1 FOR UPDATE",[target.id]):null;
   let targetStability:ReturnType<typeof evaluateContactBodyStability>|null=null;
   if(target){
    const targetBase=calculateBodyBalanceResponse(contact.penetration,approach,{x:-contact.normal.x,y:-contact.normal.y});
    targetStability=evaluateContactBodyStability({
     velocityWorld:{x:0,y:0},
     impulseWorld:{x:-actorImpulse.x,y:-actorImpulse.y},
     yawRadians:yawOf(target),
     motionState:target.motion_state==="running"?"running":target.motion_state==="walking"?"walking":"stationary",
     baseState:targetBase.state,baseBalance:targetBase.balance,baseDurationMs:targetBase.durationMs,
    });
   }
   const actorExisting=bodyState.rows[0],actorExistingActive=!!actorExisting?.state_until&&new Date(actorExisting.state_until).getTime()>Date.now();
   const actorState=actorExistingActive&&(actorExisting?.body_state==="fallen"||actorExisting?.body_state==="recovering")?(actorStability.state==="fallen"?"fallen":actorExisting.body_state):actorStability.state;
   const actorDuration=actorExistingActive&&actorState===actorExisting?.body_state?Math.max(0,new Date(actorExisting.state_until!).getTime()-Date.now()):actorStability.durationMs;
   const targetStored=targetBodyState?.rows[0],targetExistingActive=!!targetStored?.state_until&&new Date(targetStored.state_until).getTime()>Date.now();
   const targetState=targetStability&&targetExistingActive&&(targetStored?.body_state==="fallen"||targetStored?.body_state==="recovering")?(targetStability.state==="fallen"?"fallen":targetStored.body_state):targetStability?.state;
   const targetDuration=targetStability&&targetExistingActive&&targetState===targetStored?.body_state?Math.max(0,new Date(targetStored!.state_until!).getTime()-Date.now()):targetStability?.durationMs??0;
   contact.balance=actorStability.balance;
   contact.bodyState=actorState;
   contact.stateDurationMs=actorDuration;
   contact.impulse=actorBase.impulse;
   contact.counterpartBodyState=targetState??"standing";
   contact.counterpartBalance=targetStability?.balance??1;
   contact.counterpartStateDurationMs=targetDuration;
   contact.counterpartImpulse=targetStability?{x:-actorBase.impulse.x,y:-actorBase.impulse.y}:undefined;
   contact.pose=buildArticulatedBodyPose({state:actorState,balance:actorStability.balance,impulseWorld:actorImpulse,yawRadians:actorYaw,rootPosition:{x,y},handAnchors:bodyState.rows[0]?.support_anchors});
   contact.counterpartPose=targetStability&&target?buildArticulatedBodyPose({
    state:targetState??"standing",balance:targetStability.balance,
    impulseWorld:{x:-actorImpulse.x,y:-actorImpulse.y},yawRadians:yawOf(target),rootPosition:{x:Number(contact.displacedPosition?.x??target.spatial_x),y:Number(contact.displacedPosition?.y??target.spatial_y)},handAnchors:targetStored?.support_anchors,
   }):undefined;
   const persistBalance=async(membershipId:string,balance:number,state:"standing"|"staggering"|"fallen"|"recovering",ix:number,iy:number,durationMs:number,anchors:ReturnType<typeof buildArticulatedBodyPose>["handAnchors"])=>db.query(
    "INSERT INTO rb_spatial_body_states(membership_id,balance,body_state,impulse_x,impulse_y,state_until,support_anchors,updated_at) VALUES($1,$2,$3,$4,$5,CASE WHEN $6::int>0 THEN now()+($6::text||' milliseconds')::interval ELSE NULL END,$7::jsonb,now()) ON CONFLICT(membership_id) DO UPDATE SET balance=CASE WHEN EXCLUDED.body_state='standing' THEN EXCLUDED.balance ELSE LEAST(rb_spatial_body_states.balance,EXCLUDED.balance) END,body_state=CASE WHEN rb_spatial_body_states.body_state='fallen' AND rb_spatial_body_states.state_until>now() THEN 'fallen' ELSE EXCLUDED.body_state END,impulse_x=EXCLUDED.impulse_x,impulse_y=EXCLUDED.impulse_y,state_until=CASE WHEN rb_spatial_body_states.body_state='fallen' AND rb_spatial_body_states.state_until>now() THEN rb_spatial_body_states.state_until WHEN EXCLUDED.body_state='standing' THEN NULL ELSE EXCLUDED.state_until END,support_anchors=EXCLUDED.support_anchors,updated_at=now()",
    [membershipId,balance,state,ix,iy,durationMs,anchors?JSON.stringify(anchors):null],
   );
   if(actorState!=="standing"||actorExisting)await persistBalance(m.id,actorStability.balance,actorState,actorBase.impulse.x,actorBase.impulse.y,actorDuration,contact.pose?.handAnchors??null);
   if(target&&targetStability&&targetState&&(targetState!=="standing"||targetStored))await persistBalance(target.id,targetStability.balance,targetState,-actorBase.impulse.x,-actorBase.impulse.y,targetDuration,contact.counterpartPose?.handAnchors??null);
   await db.query(
    "INSERT INTO rb_spatial_events(world_id,membership_id,identity_id,event_type,payload) VALUES($1,$2,$3,'body.contact',$4::jsonb)",
    [worldId,m.id,identityId,JSON.stringify({
     otherMembershipId:contact.otherMembershipId,kind:contact.kind,normal:contact.normal,
     penetrationMeters:contact.penetration,position:{x,y,z},
     balance:actorStability.balance,bodyState:actorState,
     stateDurationMs:actorDuration,impulse:actorBase.impulse,
     counterpartBodyState:targetState??"standing",
     counterpartBalance:targetStability?.balance??1,
     counterpartStateDurationMs:targetDuration,
     counterpartImpulse:targetStability?{x:-actorBase.impulse.x,y:-actorBase.impulse.y}:null,
    })],
   );
  }
 }else if(input.mode==="physical"){
  if(!input.gps)throw new Error("gps_required");
  const sampleTime=Date.parse(input.observedAt),now=Date.now();
  if(!Number.isFinite(sampleTime)||sampleTime<now-15000||sampleTime>now+5000)throw new Error("physical_safety_block");
  if(input.gps.accuracyM>25)throw new Error("physical_safety_block");
  if(input.motionState==="vehicle")throw new Error("physical_safety_block");
  const world=await db.query<{spatial_config:Record<string,unknown>}>(`SELECT spatial_config FROM rb_worlds WHERE id=$1 AND lifecycle_state='published'`,[worldId]);
  const config=world.rows[0]?.spatial_config??{},origin=config.origin;
  if(!origin||typeof origin!=="object"||typeof (origin as Record<string,unknown>).latitude!=="number"||typeof (origin as Record<string,unknown>).longitude!=="number")throw new Error("world_geospatial_origin_required");
  const originLat=(origin as Record<string,unknown>).latitude,originLon=(origin as Record<string,unknown>).longitude;
  if(typeof originLat!=="number"||!Number.isFinite(originLat)||originLat< -90||originLat>90||typeof originLon!=="number"||!Number.isFinite(originLon)||originLon< -180||originLon>180)throw new Error("world_geospatial_origin_invalid");
  const local=projectWgs84ToLocalMeters(input.gps.latitude,input.gps.longitude,originLat,originLon);
  x=local.x;y=local.y;z=input.gps.altitude??0;accuracy=input.gps.accuracyM;
  const zones=await db.query<{geometry:Record<string,unknown>}>(`SELECT geometry FROM rb_spatial_safety_zones WHERE world_id=$1 AND active=true AND safety_level='restricted'`,[worldId]);
  for(const zone of zones.rows){const parsed=validateLocalPolygon(zone.geometry);if(parsed.valid&&pointInLocalPolygon({x,y},parsed.polygon))throw new Error("physical_safety_block");}
  if(m.presence_mode==="physical"&&m.position_accuracy_m!==null){
   const previous=new Date(m.spatial_updated_at).getTime(),now=Date.now(),elapsed=Math.max((now-previous)/1000,1);
   const distance=Math.hypot(x-Number(m.spatial_x),y-Number(m.spatial_y),z-Number(m.spatial_z));
   const maxSpeed=input.motionState==="running"?6:input.motionState==="walking"?3.2:1.8;
   if(distance/elapsed>maxSpeed+Math.max(0,accuracy??0)/elapsed)throw new Error("physical_safety_block");
  }
 }
 if(input.mode==="spectator"){x=Number(m.spatial_x);y=Number(m.spatial_y);z=Number(m.spatial_z);}
 const rot=input.rotation??{x:Number(m.rotation_x),y:Number(m.rotation_y),z:Number(m.rotation_z),w:Number(m.rotation_w)};
 const updated=await db.query<MembershipRow>(`UPDATE rb_world_memberships SET presence_mode=$2,spatial_x=$3,spatial_y=$4,spatial_z=$5,
 rotation_x=$6,rotation_y=$7,rotation_z=$8,rotation_w=$9,position_accuracy_m=$10,motion_state=$11,
 movement_sequence=movement_sequence+1,spatial_updated_at=now(),last_seen_at=now()
 WHERE id=$1 AND movement_sequence=$12 RETURNING ${fields}`,[m.id,input.mode,x,y,z,rot.x,rot.y,rot.z,rot.w,accuracy,motionState,input.expectedSequence]);
 if(!updated.rows[0])throw new Error("spatial_version_conflict");
 await db.query("UPDATE rb_spatial_control_leases SET expires_at=now()+interval '90 seconds' WHERE membership_id=$1",[m.id]);
 await db.query("INSERT INTO rb_spatial_events(world_id,membership_id,identity_id,event_type,payload) VALUES($1,$2,$3,'presence.moved',$4::jsonb)",[worldId,m.id,identityId,JSON.stringify({mode:input.mode,sequence:Number(updated.rows[0].movement_sequence),position:{x,y,z},accuracyM:accuracy,motionState})]);
 await appendAuditEventInTransaction(db,{actorIdentityId:identityId,subjectIdentityId:identityId,eventType:"spatial.presence.updated",outcome:"success",source:"spatial-engine",metadata:{worldId,membershipId:m.id,mode:input.mode,sequence:Number(updated.rows[0].movement_sequence)}});
 await db.query("COMMIT");return {...map(updated.rows[0]),contacts:bodyContacts};
 }catch(e){try{await db.query("ROLLBACK");}catch{}throw e;}finally{db.release();}}
export async function getNearbyPresence(worldId:string,identityId:string,radiusMeters:number){
 const world=await getDatabasePool().query<{visibility:string;owner_identity_id:string}>(`SELECT visibility,owner_identity_id FROM rb_worlds WHERE id=$1 AND lifecycle_state='published'`,[worldId]);
 const w=world.rows[0];if(!w||(w.visibility!=="public"&&w.owner_identity_id!==identityId))throw new Error("world_not_available");
 const own=await getDatabasePool().query<{spatial_x:number;spatial_y:number;instance_id:string}>(`SELECT spatial_x,spatial_y,instance_id FROM rb_world_memberships WHERE world_id=$1 AND identity_id=$2 AND membership_state='active'`,[worldId,identityId]);
 const origin=own.rows[0];if(!origin)throw new Error("active_world_membership_required");
 const q=await getDatabasePool().query(`SELECT id,identity_id,avatar_id,instance_id,spatial_x,spatial_y,spatial_z,presence_mode,motion_state,spatial_updated_at
 FROM rb_world_memberships WHERE world_id=$1 AND membership_state='active'
 AND abs(spatial_x-$2)<= $3 AND abs(spatial_y-$4)<= $3
 AND ((spatial_x-$2)*(spatial_x-$2)+(spatial_y-$4)*(spatial_y-$4)) <= $3*$3
 ORDER BY spatial_updated_at DESC LIMIT 200`,[worldId,origin.spatial_x,radiusMeters,origin.spatial_y]);
 return q.rows;
}
export interface BodyRecoveryEvent {
 worldId:string;identityId:string;avatarId:string|null;membershipId:string;
 bodyState:"standing"|"recovering";balance:number;impulse:{x:number;y:number};stateDurationMs:number;pose:ReturnType<typeof buildArticulatedBodyPose>;
}
export async function advanceBodyRecovery(limit=200):Promise<BodyRecoveryEvent[]> {
 const db=await getDatabasePool().connect();
 try {
  await db.query("BEGIN");
  const due=await db.query<{membership_id:string;world_id:string;identity_id:string;avatar_id:string|null;body_state:string;balance:number;impulse_x:number;impulse_y:number;rotation_x:number;rotation_y:number;rotation_z:number;rotation_w:number;spatial_x:number;spatial_y:number;support_anchors:unknown}>(`SELECT s.membership_id,m.world_id,m.identity_id,m.avatar_id,s.body_state,s.balance,s.impulse_x,s.impulse_y,m.rotation_x,m.rotation_y,m.rotation_z,m.rotation_w,m.spatial_x,m.spatial_y,s.support_anchors FROM rb_spatial_body_states s JOIN rb_world_memberships m ON m.id=s.membership_id WHERE s.body_state IN ('staggering','fallen','recovering') AND s.state_until IS NOT NULL AND s.state_until<=now() AND m.membership_state='active' AND m.presence_mode='remote' ORDER BY s.state_until,s.membership_id LIMIT $1 FOR UPDATE OF s SKIP LOCKED`,[Math.max(1,Math.min(500,Math.floor(limit)))]);
  const events:BodyRecoveryEvent[]=[];
  for(const row of due.rows){
   const recovering=row.body_state!=="recovering",nextState=recovering?"recovering":"standing";
   const balance=recovering?Math.max(Number(row.balance),0.65):1;
   const impulse=recovering?{x:Number(row.impulse_x),y:Number(row.impulse_y)}:{x:0,y:0};
   const duration=recovering?600:0;
   const yaw=Math.atan2(2*(Number(row.rotation_w)*Number(row.rotation_z)+Number(row.rotation_x)*Number(row.rotation_y)),1-2*(Number(row.rotation_y)**2+Number(row.rotation_z)**2));
   const pose=buildArticulatedBodyPose({state:nextState,balance,impulseWorld:impulse,yawRadians:yaw,rootPosition:{x:Number(row.spatial_x),y:Number(row.spatial_y)},handAnchors:row.support_anchors});
   await db.query("UPDATE rb_spatial_body_states SET body_state=$2,balance=$3,impulse_x=$4,impulse_y=$5,state_until=CASE WHEN $6::int>0 THEN now()+($6::text||' milliseconds')::interval ELSE NULL END,support_anchors=$7::jsonb,updated_at=now() WHERE membership_id=$1",[row.membership_id,nextState,balance,impulse.x,impulse.y,duration,pose.handAnchors?JSON.stringify(pose.handAnchors):null]);
   await db.query("INSERT INTO rb_spatial_events(world_id,membership_id,identity_id,event_type,payload) VALUES($1,$2,$3,'body.state_changed',$4::jsonb)",[row.world_id,row.membership_id,row.identity_id,JSON.stringify({from:row.body_state,to:nextState,balance,impulse,stateDurationMs:duration,pose,source:"simulation_tick"})]);
   events.push({worldId:row.world_id,identityId:row.identity_id,avatarId:row.avatar_id,membershipId:row.membership_id,bodyState:nextState,balance,impulse,stateDurationMs:duration,pose});
  }
  await db.query("COMMIT");return events;
 } catch(error){try{await db.query("ROLLBACK");}catch{}throw error;} finally {db.release();}
}

import {getDatabasePool} from "../../system/database.js";
import {pointInLocalPolygon,validateLocalPolygon} from "./geospatial.js";
import {evaluateMobilitySafety,type MobilityMotion} from "./mobility-safety.js";
export async function getMobilitySafetyStatus(worldId:string,identityId:string){
 const q=await getDatabasePool().query<{presence_mode:"remote"|"physical"|"spectator";motion_state:MobilityMotion;position_accuracy_m:number|null;spatial_updated_at:Date;spatial_x:number;spatial_y:number}>(
  `SELECT presence_mode,motion_state,position_accuracy_m,spatial_updated_at,spatial_x,spatial_y
   FROM rb_world_memberships WHERE world_id=$1 AND identity_id=$2 AND membership_state='active'`,[worldId,identityId]);
 const m=q.rows[0];if(!m)throw new Error("active_world_membership_required");
 let restricted=false,caution=false;
 if(m.presence_mode==="physical"){
  const zones=await getDatabasePool().query<{safety_level:"restricted"|"caution";geometry:Record<string,unknown>}>(
   `SELECT safety_level,geometry FROM rb_spatial_safety_zones WHERE world_id=$1 AND active=true`,[worldId]);
  for(const zone of zones.rows){const polygon=validateLocalPolygon(zone.geometry);if(polygon.valid&&pointInLocalPolygon({x:Number(m.spatial_x),y:Number(m.spatial_y)},polygon.polygon)){
   if(zone.safety_level==="restricted")restricted=true;else caution=true;
  }}
 }
 const age=Date.now()-new Date(m.spatial_updated_at).getTime();
 const decision=evaluateMobilitySafety({mode:m.presence_mode,motion:m.motion_state,accuracyM:m.position_accuracy_m,sampleAgeMs:age,inRestrictedZone:restricted,inCautionZone:caution});
 return{...decision,observedAt:new Date(m.spatial_updated_at).toISOString(),gpsAccuracyM:m.position_accuracy_m,generatedAt:new Date().toISOString()};
}

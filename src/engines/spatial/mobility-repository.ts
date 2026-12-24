import {getDatabasePool} from "../../system/database.js";
import {pointInLocalPolygon,validateLocalPolygon} from "./geospatial.js";
import {evaluateMobilitySafety,type MobilityMotion} from "./mobility-safety.js";
export async function getMobilitySafetyStatus(worldId:string,identityId:string){
 const db=getDatabasePool();
 const q=await db.query<{presence_mode:"remote"|"physical"|"spectator";motion_state:MobilityMotion;position_accuracy_m:number|null;spatial_updated_at:Date;spatial_x:number;spatial_y:number}>(
  `SELECT presence_mode,motion_state,position_accuracy_m,spatial_updated_at,spatial_x,spatial_y
   FROM rb_world_memberships WHERE world_id=$1 AND identity_id=$2 AND membership_state='active'`,[worldId,identityId]);
 const m=q.rows[0];if(!m)throw new Error("active_world_membership_required");
 let restricted=false,caution=false;
 if(m.presence_mode==="physical"){
  const zones=await db.query<{safety_level:"restricted"|"caution";geometry:Record<string,unknown>}>(
   `SELECT safety_level,geometry FROM rb_spatial_safety_zones WHERE world_id=$1 AND active=true`,[worldId]);
  for(const zone of zones.rows){const polygon=validateLocalPolygon(zone.geometry);if(polygon.valid&&pointInLocalPolygon({x:Number(m.spatial_x),y:Number(m.spatial_y)},polygon.polygon)){
   if(zone.safety_level==="restricted")restricted=true;else caution=true;
  }}
 }
 const sensor=await db.query<{activity:MobilityMotion;confidence:number;platform:"android"|"ios";sampled_at:Date;received_at:Date}>(
  `SELECT activity,confidence,platform,sampled_at,received_at FROM rb_mobility_sensor_events
   WHERE world_id=$1 AND identity_id=$2 AND received_at>now()-interval '30 seconds'
   ORDER BY received_at DESC LIMIT 1`,[worldId,identityId]);
 const native=sensor.rows[0];
 const nativeFresh=Boolean(native&&Date.now()-new Date(native.sampled_at).getTime()<=35000);
 const nativeTrusted=Boolean(nativeFresh&&native&&native.confidence>=70);
 const effectiveMotion=nativeTrusted&&native?native.activity:m.motion_state;
 const age=Date.now()-new Date(m.spatial_updated_at).getTime();
 const decision=evaluateMobilitySafety({mode:m.presence_mode,motion:effectiveMotion,accuracyM:m.position_accuracy_m,sampleAgeMs:age,inRestrictedZone:restricted,inCautionZone:caution});
 return{...decision,observedAt:new Date(m.spatial_updated_at).toISOString(),gpsAccuracyM:m.position_accuracy_m,
  sensorObservation:native?{platform:native.platform,activity:native.activity,confidence:native.confidence,sampledAt:new Date(native.sampled_at).toISOString(),used:nativeTrusted}:null,
  generatedAt:new Date().toISOString()};
}

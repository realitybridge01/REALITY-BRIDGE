import {getDatabasePool} from "../../system/database.js";
import type {MobilitySensorObservation} from "./mobility-sensor.js";
export async function recordMobilitySensorObservation(input:{worldId:string;identityId:string;sessionId:string;observation:MobilitySensorObservation}){
 const db=getDatabasePool();
 const membership=await db.query(
  `SELECT 1 FROM rb_world_memberships WHERE world_id=$1 AND identity_id=$2 AND membership_state='active' AND presence_mode='physical'`,
  [input.worldId,input.identityId]);
 if(!membership.rowCount)throw new Error("active_physical_membership_required");
 const result=await db.query(
  `INSERT INTO rb_mobility_sensor_events(world_id,identity_id,session_id,platform,activity,confidence,sampled_at)
   VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,received_at`,
  [input.worldId,input.identityId,input.sessionId,input.observation.platform,input.observation.activity,input.observation.confidence,input.observation.sampledAt]);
 return{id:String(result.rows[0].id),receivedAt:new Date(result.rows[0].received_at).toISOString(),accepted:true,advisory:true};
}

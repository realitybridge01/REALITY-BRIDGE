import {getDatabasePool} from "../../system/database.js";
import {appendAuditEventInTransaction} from "../audit/repository.js";
import {validateLocalPolygon} from "./geospatial.js";
export type SafetyLevel="restricted"|"caution";
export async function createSafetyZone(input:{worldId:string;actorIdentityId:string;zoneKey:string;safetyLevel:SafetyLevel;geometry:unknown;source?:string}){
 if(!/^[a-zA-Z0-9_-]{3,64}$/.test(input.zoneKey))throw new Error("zone_key_invalid");
 const parsed=validateLocalPolygon(input.geometry);if(!parsed.valid)throw new Error(parsed.errors.join(","));
 const db=await getDatabasePool().connect();try{await db.query("BEGIN");
 const world=await db.query("SELECT id FROM rb_worlds WHERE id=$1 AND owner_identity_id=$2 FOR UPDATE",[input.worldId,input.actorIdentityId]);
 if(!world.rows[0])throw new Error("world_owner_required");
 const inserted=await db.query(`INSERT INTO rb_spatial_safety_zones(world_id,zone_key,safety_level,geometry,source)
 VALUES($1,$2,$3,$4::jsonb,$5) RETURNING id,world_id,zone_key,safety_level,geometry,active,source,created_at`,
 [input.worldId,input.zoneKey,input.safetyLevel,JSON.stringify(parsed.polygon),input.source??"operator"]);
 await appendAuditEventInTransaction(db,{actorIdentityId:input.actorIdentityId,subjectIdentityId:input.actorIdentityId,eventType:"spatial.safety_zone.created",outcome:"success",source:"spatial-engine",metadata:{worldId:input.worldId,zoneId:inserted.rows[0].id,zoneKey:input.zoneKey,safetyLevel:input.safetyLevel}});
 await db.query("COMMIT");return inserted.rows[0];
 }catch(error){try{await db.query("ROLLBACK");}catch{}throw error;}finally{db.release();}
}
export async function listSafetyZones(worldId:string,identityId:string){
 const q=await getDatabasePool().query(`SELECT z.id,z.world_id,z.zone_key,z.safety_level,z.geometry,z.active,z.source,z.created_at
 FROM rb_spatial_safety_zones z JOIN rb_worlds w ON w.id=z.world_id
 WHERE z.world_id=$1 AND (w.visibility='public' OR w.owner_identity_id=$2)
 ORDER BY z.zone_key`,[worldId,identityId]);
 return q.rows;
}

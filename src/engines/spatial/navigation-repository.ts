import type {PoolClient,QueryResultRow} from "pg";
import {createHash} from "node:crypto";
import {getDatabasePool} from "../../system/database.js";
import type {SpatialRoom,RoomPortal,RoomPoint} from "./rooms.js";
import type {SpatialNavigationWall} from "./navigation-geometry.js";
import type {SpatialNavigationObstaclePolygon} from "./navigation-path.js";
import {validateSpatialRoom,buildRoomConnections} from "./rooms.js";

const MAX_ROOMS=512,MAX_PORTALS=2048,MAX_WALLS=256,MAX_OBSTACLES=32,MAX_OBSTACLE_VERTICES=128;
const CYLINDER_SIDES=16;

interface RoomRow extends QueryResultRow {id:string;room_key:string;vertices:unknown;floor_z:number|string;ceiling_z:number|string}
interface PortalRow extends QueryResultRow {id:string;room_a_id:string;room_b_id:string;wall_id:string;opening_index:number;opening_state:string}
interface WallRow extends QueryResultRow {id:string;start_x:number|string;start_y:number|string;end_x:number|string;end_y:number|string;thickness_m:number|string;min_z:number|string;max_z:number|string;openings:unknown}
interface PolygonRow extends QueryResultRow {id:string;vertices:unknown;min_z:number|string;max_z:number|string}
interface CylinderRow extends QueryResultRow {id:string;spatial_x:number|string;spatial_y:number|string;radius_m:number|string;min_z:number|string;max_z:number|string}

export interface PersistedSpatialNavigationGeometry {
 worldId:string;
 instanceId:string;
 rooms:SpatialRoom[];
 portals:RoomPortal[];
 walls:SpatialNavigationWall[];
 obstacles:SpatialNavigationObstaclePolygon[];
 obstaclesByRoom:Record<string,SpatialNavigationObstaclePolygon[]>;
 geometryRevision:string;
}
function finite(value:unknown):number {
 const number=typeof value==="number"?value:typeof value==="string"&&value.trim()!==""?Number(value):NaN;
 if(!Number.isFinite(number))throw new Error("spatial_navigation_geometry_invalid");
 return number;
}
function parseRing(value:unknown):RoomPoint[] {
 if(!Array.isArray(value)||value.length<4||value.length>129)throw new Error("spatial_navigation_geometry_invalid");
 return value.map(point=>{
  if(!point||typeof point!=="object"||Array.isArray(point))throw new Error("spatial_navigation_geometry_invalid");
  const item=point as Record<string,unknown>;
  return{x:finite(item.x),y:finite(item.y)};
 });
}
function parseOpenings(value:unknown):SpatialNavigationWall["openings"] {
 if(!Array.isArray(value)||value.length>32)throw new Error("spatial_navigation_geometry_invalid");
 return value.map(item=>{
  if(!item||typeof item!=="object"||Array.isArray(item))throw new Error("spatial_navigation_geometry_invalid");
  const opening=item as Record<string,unknown>;
  if(opening.state!=="open"&&opening.state!=="closed")throw new Error("spatial_navigation_geometry_invalid");
  return{start:finite(opening.start),end:finite(opening.end),state:opening.state};
 });
}
function cylinderFootprint(row:CylinderRow):SpatialNavigationObstaclePolygon {
 const x=finite(row.spatial_x),y=finite(row.spatial_y),radius=finite(row.radius_m);
 if(radius<=0||radius>100)throw new Error("spatial_navigation_geometry_invalid");
 // Circumscribed polygon: it never understates the persisted cylinder footprint.
 const conservativeRadius=radius/Math.cos(Math.PI/CYLINDER_SIDES),vertices:RoomPoint[]=[];
 for(let index=0;index<CYLINDER_SIDES;index++){
  const angle=(2*Math.PI*index)/CYLINDER_SIDES;
  vertices.push({x:x+Math.cos(angle)*conservativeRadius,y:y+Math.sin(angle)*conservativeRadius});
 }
 vertices.push({...vertices[0]!});
 return{id:row.id,vertices,minZ:finite(row.min_z),maxZ:finite(row.max_z)};
}

/** Loads one immutable, instance-scoped geometry snapshot for route planning. */
export async function loadPersistedSpatialNavigationGeometry(worldId:string,instanceId:string,identityId:string):Promise<PersistedSpatialNavigationGeometry>{
 if(typeof worldId!=="string"||!worldId||typeof instanceId!=="string"||!instanceId||typeof identityId!=="string"||!identityId)throw new Error("spatial_navigation_scope_invalid");
 const client:PoolClient=await getDatabasePool().connect();
 try{
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const instance=await client.query("SELECT id FROM rb_world_instances WHERE id=$1 AND world_id=$2 AND lifecycle_state='running'",[instanceId,worldId]);
  if(!instance.rows[0])throw new Error("spatial_navigation_instance_not_found");
  const membership=await client.query(
   `SELECT 1 FROM rb_world_memberships m JOIN rb_identities i ON i.id=m.identity_id
    WHERE m.world_id=$1 AND m.instance_id=$2 AND m.identity_id=$3
      AND m.membership_state='active' AND i.status='active' LIMIT 1`,
   [worldId,instanceId,identityId]);
  if(!membership.rowCount)throw new Error("spatial_navigation_membership_required");

  const roomResult=await client.query<RoomRow>(
   "SELECT id,room_key,vertices,floor_z,ceiling_z FROM rb_spatial_rooms WHERE world_id=$1 AND instance_id=$2 AND lifecycle_state='active' ORDER BY id LIMIT 513",
   [worldId,instanceId]);
  if(roomResult.rows.length>MAX_ROOMS)throw new Error("spatial_navigation_room_limit_exceeded");
  const rooms:SpatialRoom[]=roomResult.rows.map(row=>{
   const room={id:row.id,key:row.room_key,vertices:parseRing(row.vertices),floorZ:finite(row.floor_z),ceilingZ:finite(row.ceiling_z)};
   validateSpatialRoom(room);return room;
  });

  const wallResult=await client.query<WallRow>(
   "SELECT id,start_x,start_y,end_x,end_y,thickness_m,min_z,max_z,openings FROM rb_spatial_walls WHERE world_id=$1 AND instance_id=$2 AND lifecycle_state='active' ORDER BY id LIMIT 257",
   [worldId,instanceId]);
  if(wallResult.rows.length>MAX_WALLS)throw new Error("spatial_navigation_wall_limit_exceeded");
  const walls:SpatialNavigationWall[]=wallResult.rows.map(row=>({
   id:row.id,start:{x:finite(row.start_x),y:finite(row.start_y)},end:{x:finite(row.end_x),y:finite(row.end_y)},
   thickness:finite(row.thickness_m),minZ:finite(row.min_z),maxZ:finite(row.max_z),openings:parseOpenings(row.openings),
  }));

  const portalResult=await client.query<PortalRow>(
   `SELECT p.id,p.room_a_id,p.room_b_id,p.wall_id,p.opening_index,
     w.openings -> p.opening_index::integer ->> 'state' AS opening_state
    FROM rb_spatial_room_portals p
    JOIN rb_spatial_walls w ON w.id=p.wall_id AND w.world_id=p.world_id AND w.instance_id=p.instance_id
    WHERE p.world_id=$1 AND p.instance_id=$2 AND p.lifecycle_state='active' AND w.lifecycle_state='active'
    ORDER BY p.id LIMIT 2049`,
   [worldId,instanceId]);
  if(portalResult.rows.length>MAX_PORTALS)throw new Error("spatial_navigation_portal_limit_exceeded");
  const portals:RoomPortal[]=portalResult.rows.map(row=>{
   if(row.opening_state!=="open"&&row.opening_state!=="closed")throw new Error("spatial_navigation_portal_geometry_invalid");
   return{id:row.id,roomAId:row.room_a_id,roomBId:row.room_b_id,wallId:row.wall_id,openingIndex:Number(row.opening_index),openingState:row.opening_state as "open"|"closed"};
  });
  // Validate graph references before exposing the snapshot to a route planner.
  buildRoomConnections(rooms,portals);

  const polygonResult=await client.query<PolygonRow>(
   "SELECT id,vertices,min_z,max_z FROM rb_spatial_static_polygons WHERE world_id=$1 AND instance_id=$2 AND lifecycle_state='active' ORDER BY id LIMIT 33",
   [worldId,instanceId]);
  const cylinderResult=await client.query<CylinderRow>(
   "SELECT id,spatial_x,spatial_y,radius_m,min_z,max_z FROM rb_spatial_static_obstacles WHERE world_id=$1 AND instance_id=$2 AND lifecycle_state='active' ORDER BY id LIMIT 33",
   [worldId,instanceId]);
  if(polygonResult.rows.length+cylinderResult.rows.length>MAX_OBSTACLES)throw new Error("spatial_navigation_obstacle_limit_exceeded");
  const obstacles:SpatialNavigationObstaclePolygon[]=[
   ...polygonResult.rows.map(row=>({id:row.id,vertices:parseRing(row.vertices),minZ:finite(row.min_z),maxZ:finite(row.max_z)})),
   ...cylinderResult.rows.map(cylinderFootprint),
  ];
  const totalVertices=obstacles.reduce((sum,obstacle)=>sum+obstacle.vertices.length-1,0);
  if(totalVertices>MAX_OBSTACLE_VERTICES)throw new Error("spatial_navigation_obstacle_vertex_limit_exceeded");
  const obstaclesByRoom:Record<string,SpatialNavigationObstaclePolygon[]>={};
  for(const room of rooms)obstaclesByRoom[room.id]=obstacles;
  // Hash the complete normalized snapshot, including obstacles even when no rooms exist.
  const canonical={
   worldId,instanceId,
   rooms:[...rooms].sort((a,b)=>a.id.localeCompare(b.id)),
   portals:[...portals].sort((a,b)=>a.id.localeCompare(b.id)),
   walls:[...walls].sort((a,b)=>a.id.localeCompare(b.id)),
   obstacles:[...obstacles].sort((a,b)=>a.id.localeCompare(b.id)),
  };
  const geometryRevision=createHash("sha256").update(JSON.stringify(canonical)).digest("hex");

  await client.query("COMMIT");
  return{worldId,instanceId,rooms,portals,walls,obstacles,obstaclesByRoom,geometryRevision};
 }catch(error){
  try{await client.query("ROLLBACK");}catch{}
  throw error;
 }finally{client.release();}
}

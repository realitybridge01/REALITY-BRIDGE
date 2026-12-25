import {planSpatialNavigation,type SpatialNavigationEndpoint,type SpatialNavigationPlan,type SpatialNavigationPortalStep} from "./navigation.js";
import type {RoomPortal,SpatialRoom} from "./rooms.js";

export interface SpatialWallOpening {start:number;end:number;state:"open"|"closed"}
export interface SpatialNavigationWall {
 id:string;
 start:{x:number;y:number};
 end:{x:number;y:number};
 thickness:number;
 minZ:number;
 maxZ:number;
 openings:SpatialWallOpening[];
}
export interface SpatialNavigationWaypoint {x:number;y:number;z:number;kind:"approach"|"threshold"|"exit"}
export interface SpatialNavigationGeometryStep extends SpatialNavigationPortalStep {
 openingWidthM:number;
 requiredClearWidthM:number;
 waypoints:[SpatialNavigationWaypoint,SpatialNavigationWaypoint,SpatialNavigationWaypoint];
}
export interface SpatialNavigationGeometryPlan {
 status:"route_found"|"same_room"|"origin_outside_rooms"|"destination_outside_rooms"|"no_open_route"|"portal_geometry_missing"|"portal_closed"|"portal_too_narrow"|"portal_geometry_invalid";
 roomIds:string[];
 portalSteps:SpatialNavigationGeometryStep[];
}
export interface SpatialNavigationGeometryOptions {bodyRadiusM?:number;clearanceM?:number;crossingZ?:number}
const MAX_WALLS=256;
const MAX_COORDINATE=1_000_000;
const DEFAULT_BODY_RADIUS_M=0.38;
const DEFAULT_CLEARANCE_M=0.10;
function validPoint(point:{x:number;y:number}):boolean {
 return !!point&&Number.isFinite(point.x)&&Number.isFinite(point.y)&&Math.abs(point.x)<=MAX_COORDINATE&&Math.abs(point.y)<=MAX_COORDINATE;
}
function roomCenter(room:SpatialRoom):{x:number;y:number}{
 const vertices=room.vertices.slice(0,-1);
 const area2=vertices.reduce((sum,p,i)=>{const q=vertices[(i+1)%vertices.length];return sum+p.x*q.y-q.x*p.y;},0);
 if(Math.abs(area2)<1e-8)throw new Error("spatial_navigation_room_geometry_invalid");
 let x=0,y=0;
 for(let i=0;i<vertices.length;i++){const p=vertices[i],q=vertices[(i+1)%vertices.length],cross=p.x*q.y-q.x*p.y;x+=(p.x+q.x)*cross;y+=(p.y+q.y)*cross;}
 return{x:x/(3*area2),y:y/(3*area2)};
}
function invalidPlan(status:SpatialNavigationGeometryPlan["status"],base:SpatialNavigationPlan):SpatialNavigationGeometryPlan{
 return{status,roomIds:base.roomIds,portalSteps:[]};
}

/** Converts a room-portal route into bounded geometric approach, threshold and exit points.
 * This is a portal waypoint planner, not an obstacle-aware intra-room pathfinder.
 */
export function planSpatialNavigationGeometry(
 rooms:SpatialRoom[],
 portals:RoomPortal[],
 walls:SpatialNavigationWall[],
 request:{origin:SpatialNavigationEndpoint;destination:SpatialNavigationEndpoint},
 options:SpatialNavigationGeometryOptions={},
):SpatialNavigationGeometryPlan{
 if(!Array.isArray(walls)||walls.length>MAX_WALLS)throw new Error("spatial_navigation_wall_limit_exceeded");
 const radius=options.bodyRadiusM??DEFAULT_BODY_RADIUS_M,clearance=options.clearanceM??DEFAULT_CLEARANCE_M;
 if(!Number.isFinite(radius)||radius<=0||radius>2||!Number.isFinite(clearance)||clearance<0||clearance>1)throw new Error("spatial_navigation_geometry_options_invalid");
 const wallIds=new Set<string>();
 for(const wall of walls){
  if(!wall||typeof wall.id!=="string"||!wall.id||wallIds.has(wall.id)||!validPoint(wall.start)||!validPoint(wall.end)
   ||Math.hypot(wall.end.x-wall.start.x,wall.end.y-wall.start.y)<0.1||!Number.isFinite(wall.thickness)||wall.thickness<0.02||wall.thickness>2
   ||!Number.isFinite(wall.minZ)||!Number.isFinite(wall.maxZ)||wall.minZ>=wall.maxZ||!Array.isArray(wall.openings)||wall.openings.length>32)throw new Error("spatial_navigation_wall_geometry_invalid");
  wallIds.add(wall.id);let last=0;
  for(const opening of wall.openings){
   if(!opening||!Number.isFinite(opening.start)||!Number.isFinite(opening.end)||opening.start<last||opening.start<0||opening.end>1||opening.start>=opening.end||(opening.state!=="open"&&opening.state!=="closed"))throw new Error("spatial_navigation_wall_geometry_invalid");
   last=opening.end;
  }
 }
 const base=planSpatialNavigation(rooms,portals,request);
 if(base.status!=="route_found"&&base.status!=="same_room")return{...base,portalSteps:[]};
 if(base.status==="same_room")return{status:"same_room",roomIds:base.roomIds,portalSteps:[]};
 const roomById=new Map(rooms.map(room=>[room.id,room]));
 const portalById=new Map(portals.map(portal=>[portal.id,portal]));
 const wallById=new Map(walls.map(wall=>[wall.id,wall]));
 const result:SpatialNavigationGeometryStep[]=[];
 for(const step of base.portalSteps){
  const portal=portalById.get(step.portalId),wall=wallById.get(step.wallId);
  if(!portal||!wall||portal.wallId!==wall.id)return invalidPlan("portal_geometry_missing",base);
  const opening=wall.openings[step.openingIndex];
  if(!opening)return invalidPlan("portal_geometry_missing",base);
  if(opening.state!=="open"||portal.openingState!=="open")return invalidPlan("portal_closed",base);
  const dx=wall.end.x-wall.start.x,dy=wall.end.y-wall.start.y,length=Math.hypot(dx,dy);
  const openingWidthM=(opening.end-opening.start)*length;
  const requiredClearWidthM=radius*2+clearance*2;
  if(openingWidthM<requiredClearWidthM)return invalidPlan("portal_too_narrow",base);
  const t=(opening.start+opening.end)/2;
  const center={x:wall.start.x+dx*t,y:wall.start.y+dy*t};
  const normal={x:-dy/length,y:dx/length};
  const fromRoom=roomById.get(step.fromRoomId),toRoom=roomById.get(step.toRoomId);
  if(!fromRoom||!toRoom)return invalidPlan("portal_geometry_missing",base);
  const fromCenter=roomCenter(fromRoom),toCenter=roomCenter(toRoom);
  const direction=(toCenter.x-fromCenter.x)*normal.x+(toCenter.y-fromCenter.y)*normal.y;
  if(Math.abs(direction)<1e-6)return invalidPlan("portal_geometry_invalid",base);
  const sign=direction>0?1:-1;
  const offset=wall.thickness/2+radius+clearance;
  const crossingZ=options.crossingZ??Math.max(request.origin.z,request.destination.z);
  if(!Number.isFinite(crossingZ)||crossingZ<wall.minZ||crossingZ>=wall.maxZ)return invalidPlan("portal_geometry_invalid",base);
  result.push({...step,openingWidthM,requiredClearWidthM,waypoints:[
   {x:center.x-normal.x*sign*offset,y:center.y-normal.y*sign*offset,z:crossingZ,kind:"approach"},
   {x:center.x,y:center.y,z:crossingZ,kind:"threshold"},
   {x:center.x+normal.x*sign*offset,y:center.y+normal.y*sign*offset,z:crossingZ,kind:"exit"},
  ]});
 }
 return{status:"route_found",roomIds:base.roomIds,portalSteps:result};
}

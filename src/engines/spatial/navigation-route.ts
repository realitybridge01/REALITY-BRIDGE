import {findSpatialRoom,type SpatialRoom,type RoomPoint,type RoomPortal} from "./rooms.js";
import {planSpatialNavigationGeometry,type SpatialNavigationWall,type SpatialNavigationGeometryOptions,type SpatialNavigationGeometryPlan,type SpatialNavigationWaypoint} from "./navigation-geometry.js";
import {planSpatialRoomPath,type SpatialNavigationObstaclePolygon,type SpatialNavigationPathPlan} from "./navigation-path.js";

export interface SpatialNavigationRouteRequest {
 origin:{position:RoomPoint;z:number};
 destination:{position:RoomPoint;z:number};
}
export interface SpatialNavigationRoomSegment {
 roomId:string;
 points:RoomPoint[];
 distanceM:number;
 expandedNodes:number;
}
export interface SpatialNavigationRoutePlan {
 status:"route_found"|"same_room"|"origin_outside_rooms"|"destination_outside_rooms"|"no_open_route"|"portal_geometry_missing"|"portal_closed"|"portal_too_narrow"|"portal_geometry_invalid"|"endpoint_blocked"|"no_intra_room_path";
 roomIds:string[];
 roomSegments:SpatialNavigationRoomSegment[];
 portalSteps:SpatialNavigationGeometryPlan["portalSteps"];
 totalDistanceM:number;
}
export interface SpatialNavigationRouteOptions extends SpatialNavigationGeometryOptions {
 bodyRadiusM?:number;
 clearanceM?:number;
 obstaclesByRoom?:Record<string,SpatialNavigationObstaclePolygon[]>;
}
function pointOf(waypoint:SpatialNavigationWaypoint):RoomPoint{return{x:waypoint.x,y:waypoint.y};}
function fail(status:SpatialNavigationRoutePlan["status"],roomIds:string[],portalSteps:SpatialNavigationRoutePlan["portalSteps"]=[]):SpatialNavigationRoutePlan{
 return{status,roomIds,roomSegments:[],portalSteps,totalDistanceM:0};
}

/** Composes intra-room visibility paths with the ordered portal transitions for a complete static route. */
export function planSpatialNavigationRoute(
 rooms:SpatialRoom[],
 portals:RoomPortal[],
 walls:SpatialNavigationWall[],
 request:SpatialNavigationRouteRequest,
 options:SpatialNavigationRouteOptions={},
):SpatialNavigationRoutePlan{
 const geometry=planSpatialNavigationGeometry(rooms,portals,walls,request,options);
 if(geometry.status!=="route_found"&&geometry.status!=="same_room")return fail(geometry.status,geometry.roomIds);
 const roomById=new Map(rooms.map(room=>[room.id,room]));
 const segments:SpatialNavigationRoomSegment[]=[];
 let current={position:request.origin.position,z:request.origin.z};
 let totalDistanceM=0;
 const legs=geometry.status==="same_room"?[]:geometry.portalSteps;
 const destinations:Array<{roomId:string;endpoint:{position:RoomPoint;z:number};portalStep?:SpatialNavigationGeometryPlan["portalSteps"][number]}>= [];
 if(geometry.status==="same_room"){
  const room=findSpatialRoom(request.origin.position,request.origin.z,rooms);
  if(!room)return fail("origin_outside_rooms",[]);
  destinations.push({roomId:room.id,endpoint:request.destination});
 }else{
  for(const step of legs){
   destinations.push({roomId:step.fromRoomId,endpoint:{position:pointOf(step.waypoints[0]),z:step.waypoints[0].z},portalStep:step});
  }
  const last=legs[legs.length-1];
  if(last)destinations.push({roomId:last.toRoomId,endpoint:request.destination});
 }
 for(const leg of destinations){
  const room=roomById.get(leg.roomId);if(!room)return fail("no_intra_room_path",geometry.roomIds,geometry.portalSteps);
  const path:SpatialNavigationPathPlan=planSpatialRoomPath(room,options.obstaclesByRoom?.[leg.roomId]??[],{origin:{position:current.position,z:current.z},destination:leg.endpoint},{bodyRadiusM:options.bodyRadiusM,clearanceM:options.clearanceM});
  if(path.status==="endpoint_blocked")return fail("endpoint_blocked",geometry.roomIds,geometry.portalSteps);
  if(path.status!=="route_found"&&path.status!=="same_position")return fail("no_intra_room_path",geometry.roomIds,geometry.portalSteps);
  segments.push({roomId:leg.roomId,points:path.points,distanceM:path.distanceM,expandedNodes:path.expandedNodes});
  totalDistanceM+=path.distanceM;
  current=leg.endpoint;
  const portal=legs.find(step=>step.fromRoomId===leg.roomId&&Math.abs(step.waypoints[0].x-leg.endpoint.position.x)<1e-7&&Math.abs(step.waypoints[0].y-leg.endpoint.position.y)<1e-7);
  if(portal){
   const exit=portal.waypoints[2];current={position:pointOf(exit),z:exit.z};
  }
 }
 return{status:geometry.status==="same_room"?"same_room":"route_found",roomIds:geometry.roomIds,roomSegments:segments,portalSteps:geometry.portalSteps,totalDistanceM};
}

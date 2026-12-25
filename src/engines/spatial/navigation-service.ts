import {loadPersistedSpatialNavigationGeometry,type PersistedSpatialNavigationGeometry} from "./navigation-repository.js";
import {planSpatialNavigationRoute,type SpatialNavigationRouteRequest,type SpatialNavigationRoutePlan} from "./navigation-route.js";

export type AuthorizedSpatialNavigationResult=
 | {authorized:true;route:SpatialNavigationRoutePlan;geometryRevision:string}
 | {authorized:false;reason:"active_instance_membership_required"|"world_instance_unavailable"}
 | {authorized:false;reason:"spatial_navigation_geometry_changed";geometryRevision:string};

function validEndpoint(value:unknown):value is {position:{x:number;y:number};z:number}{
 if(!value||typeof value!=="object"||Array.isArray(value))return false;
 const endpoint=value as Record<string,unknown>,position=endpoint.position;
 if(!position||typeof position!=="object"||Array.isArray(position))return false;
 const point=position as Record<string,unknown>;
 return [point.x,point.y,endpoint.z].every(item=>typeof item==="number"&&Number.isFinite(item)&&Math.abs(item)<=1_000_000);
}

/** Authorizes against the exact active world-instance membership before planning a read-only route. */
export async function getAuthorizedSpatialNavigationRoute(input:{
 worldId:string;instanceId:string;identityId:string;request:SpatialNavigationRouteRequest;expectedGeometryRevision?:string;
}):Promise<AuthorizedSpatialNavigationResult>{
 const {worldId,instanceId,identityId,request,expectedGeometryRevision}=input;
 if(!worldId||!instanceId||!identityId||!request||!validEndpoint(request.origin)||!validEndpoint(request.destination)
  ||(expectedGeometryRevision!==undefined&&(typeof expectedGeometryRevision!=="string"||!/^[a-f0-9]{64}$/.test(expectedGeometryRevision))))
  throw new Error("spatial_navigation_request_invalid");
 let geometry:PersistedSpatialNavigationGeometry;
 try{geometry=await loadPersistedSpatialNavigationGeometry(worldId,instanceId,identityId);}
 catch(error){
  if(error instanceof Error&&error.message==="spatial_navigation_membership_required")
   return{authorized:false,reason:"active_instance_membership_required"};
  throw error;
 }
 if(expectedGeometryRevision!==undefined&&expectedGeometryRevision!==geometry.geometryRevision)
  return{authorized:false,reason:"spatial_navigation_geometry_changed",geometryRevision:geometry.geometryRevision};
 const route=planSpatialNavigationRoute(geometry.rooms,geometry.portals,geometry.walls,request,{
  obstaclesByRoom:geometry.obstaclesByRoom,
 });
 return{authorized:true,route,geometryRevision:geometry.geometryRevision};
}


export type SpatialNavigationExecutionValidation =
 | {valid:true;geometryRevision:string}
 | {valid:false;reason:"active_instance_membership_required"|"spatial_navigation_geometry_changed";geometryRevision?:string};

/** Read-only preflight: verifies active instance membership and route snapshot freshness. */
export async function validateSpatialNavigationExecution(input:{worldId:string;instanceId:string;identityId:string;expectedGeometryRevision:string}):Promise<SpatialNavigationExecutionValidation>{
 const {worldId,instanceId,identityId,expectedGeometryRevision}=input;
 if(!worldId||!instanceId||!identityId||typeof expectedGeometryRevision!=="string"||!/^[a-f0-9]{64}$/.test(expectedGeometryRevision))throw new Error("spatial_navigation_request_invalid");
 try{
  const geometry=await loadPersistedSpatialNavigationGeometry(worldId,instanceId,identityId);
  if(geometry.geometryRevision!==expectedGeometryRevision)return{valid:false,reason:"spatial_navigation_geometry_changed",geometryRevision:geometry.geometryRevision};
  return{valid:true,geometryRevision:geometry.geometryRevision};
 }catch(error){
  if(error instanceof Error&&error.message==="spatial_navigation_membership_required")return{valid:false,reason:"active_instance_membership_required"};
  throw error;
 }
}

import { evaluateSpatialNavigationProgress, type SpatialNavigationProgressResult } from "./navigation-progress.js";

export type AuthorizedSpatialNavigationProgressResult =
 | { authorized: true; geometryRevision: string; route: SpatialNavigationRoutePlan; progress: SpatialNavigationProgressResult | null }
 | { authorized: false; reason: "active_instance_membership_required" | "world_instance_unavailable" }
 | { authorized: false; reason: "spatial_navigation_geometry_changed"; geometryRevision: string };

/** Rebuilds the route from the current authorized geometry snapshot before evaluating advisory client progress. */
export async function getAuthorizedSpatialNavigationProgress(input: {
 worldId: string;
 instanceId: string;
 identityId: string;
 request: SpatialNavigationRouteRequest;
 position: { x: number; y: number };
 nextWaypointIndex: number;
 expectedGeometryRevision: string;
}): Promise<AuthorizedSpatialNavigationProgressResult> {
 const { worldId, instanceId, identityId, request, position, nextWaypointIndex, expectedGeometryRevision } = input;
 if (!worldId || !instanceId || !identityId || !request
  || !validEndpoint(request.origin) || !validEndpoint(request.destination)
  || !position || ![position.x, position.y].every(value => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1_000_000)
  || !Number.isInteger(nextWaypointIndex) || nextWaypointIndex < 0
  || typeof expectedGeometryRevision !== "string" || !/^[a-f0-9]{64}$/.test(expectedGeometryRevision)) {
  throw new Error("spatial_navigation_request_invalid");
 }
 let geometry: PersistedSpatialNavigationGeometry;
 try {
  geometry = await loadPersistedSpatialNavigationGeometry(worldId, instanceId, identityId);
 } catch (error) {
  if (error instanceof Error && error.message === "spatial_navigation_membership_required") {
   return { authorized: false, reason: "active_instance_membership_required" };
  }
  throw error;
 }
 if (geometry.geometryRevision !== expectedGeometryRevision) {
  return { authorized: false, reason: "spatial_navigation_geometry_changed", geometryRevision: geometry.geometryRevision };
 }
 const route = planSpatialNavigationRoute(geometry.rooms, geometry.portals, geometry.walls, request, {
  obstaclesByRoom: geometry.obstaclesByRoom,
 });
 if (route.status !== "route_found" && route.status !== "same_room") {
  return { authorized: true, geometryRevision: geometry.geometryRevision, route, progress: null };
 }
 const progress = evaluateSpatialNavigationProgress({ route, position, nextWaypointIndex });
 return { authorized: true, geometryRevision: geometry.geometryRevision, route, progress };
}

import {getDatabasePool} from "../../system/database.js";
import {loadPersistedSpatialNavigationGeometry} from "./navigation-repository.js";
import {planSpatialNavigationRoute,type SpatialNavigationRouteRequest,type SpatialNavigationRoutePlan} from "./navigation-route.js";

export type AuthorizedSpatialNavigationResult=
 | {authorized:true;route:SpatialNavigationRoutePlan}
 | {authorized:false;reason:"active_instance_membership_required"|"world_instance_unavailable"};

function validEndpoint(value:unknown):value is {position:{x:number;y:number};z:number}{
 if(!value||typeof value!=="object"||Array.isArray(value))return false;
 const endpoint=value as Record<string,unknown>,position=endpoint.position;
 if(!position||typeof position!=="object"||Array.isArray(position))return false;
 const point=position as Record<string,unknown>;
 return [point.x,point.y,endpoint.z].every(item=>typeof item==="number"&&Number.isFinite(item)&&Math.abs(item)<=1_000_000);
}

/** Authorizes against the exact active world-instance membership before planning a read-only route. */
export async function getAuthorizedSpatialNavigationRoute(input:{
 worldId:string;instanceId:string;identityId:string;request:SpatialNavigationRouteRequest;
}):Promise<AuthorizedSpatialNavigationResult>{
 const {worldId,instanceId,identityId,request}=input;
 if(!worldId||!instanceId||!identityId||!validEndpoint(request.origin)||!validEndpoint(request.destination))
  throw new Error("spatial_navigation_request_invalid");
 const membership=await getDatabasePool().query(
  `SELECT 1
   FROM rb_world_memberships m
   JOIN rb_world_instances i ON i.id=m.instance_id AND i.world_id=m.world_id
   JOIN rb_identities identity ON identity.id=m.identity_id
   WHERE m.world_id=$1 AND m.instance_id=$2 AND m.identity_id=$3
     AND m.membership_state='active' AND i.lifecycle_state='running'
     AND identity.status='active'
   LIMIT 1`,
  [worldId,instanceId,identityId],
 );
 if(!membership.rowCount)return{authorized:false,reason:"active_instance_membership_required"};
 const geometry=await loadPersistedSpatialNavigationGeometry(worldId,instanceId);
 const route=planSpatialNavigationRoute(geometry.rooms,geometry.portals,geometry.walls,request,{
  obstaclesByRoom:geometry.obstaclesByRoom,
 });
 return{authorized:true,route};
}

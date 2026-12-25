import {buildRoomConnections,findRoomPath,findSpatialRoom,type RoomPortal,type SpatialRoom,type RoomConnection,type RoomPoint} from "./rooms.js";

export interface SpatialNavigationEndpoint {position:RoomPoint;z:number}
export interface SpatialNavigationRequest {origin:SpatialNavigationEndpoint;destination:SpatialNavigationEndpoint}
export interface SpatialNavigationPortalStep {fromRoomId:string;toRoomId:string;portalId:string;wallId:string;openingIndex:number}
export interface SpatialNavigationPlan {
 status:"route_found"|"same_room"|"origin_outside_rooms"|"destination_outside_rooms"|"no_open_route";
 roomIds:string[];
 portalSteps:SpatialNavigationPortalStep[];
}
const MAX_ROOMS=512;
const MAX_PORTALS=2048;

function routeConnections(connections:RoomConnection[],fromRoomId:string,toRoomId:string):RoomConnection[]|null{
 if(fromRoomId===toRoomId)return[];
 const adjacency=new Map<string,RoomConnection[]>();
 for(const edge of connections){
  if(!edge||typeof edge.fromRoomId!=="string"||typeof edge.toRoomId!=="string"||typeof edge.portalId!=="string"||typeof edge.wallId!=="string"||!Number.isInteger(edge.openingIndex)||edge.openingIndex<0||edge.openingIndex>31)throw new Error("spatial_navigation_graph_invalid");
  const list=adjacency.get(edge.fromRoomId)??[];list.push(edge);adjacency.set(edge.fromRoomId,list);
 }
 for(const list of adjacency.values())list.sort((a,b)=>a.toRoomId.localeCompare(b.toRoomId)||a.portalId.localeCompare(b.portalId));
 const queue=[fromRoomId],previous=new Map<string,{roomId:string;edge:RoomConnection}|null>([[fromRoomId,null]]);
 for(let cursor=0;cursor<queue.length;cursor++){
  const current=queue[cursor];
  if(current===undefined)break;
  for(const edge of adjacency.get(current)??[]){
   if(previous.has(edge.toRoomId))continue;
   previous.set(edge.toRoomId,{roomId:current,edge});
   if(edge.toRoomId===toRoomId){
    const path:RoomConnection[]=[];let node=toRoomId;
    while(node!==fromRoomId){const step=previous.get(node);if(!step)throw new Error("spatial_navigation_path_corrupt");path.push(step.edge);node=step.roomId;}
    return path.reverse();
   }
   queue.push(edge.toRoomId);
   if(queue.length>MAX_ROOMS)throw new Error("spatial_navigation_graph_limit_exceeded");
  }
 }
 return null;
}

/** Builds a topological route through currently open room portals; it does not compute geometric waypoints. */
export function planSpatialNavigation(rooms:SpatialRoom[],portals:RoomPortal[],request:SpatialNavigationRequest):SpatialNavigationPlan{
 if(!Array.isArray(rooms)||rooms.length>MAX_ROOMS||!Array.isArray(portals)||portals.length>MAX_PORTALS)throw new Error("spatial_navigation_input_limit_exceeded");
 const origin=findSpatialRoom(request.origin.position,request.origin.z,rooms);
 if(!origin)return{status:"origin_outside_rooms",roomIds:[],portalSteps:[]};
 const destination=findSpatialRoom(request.destination.position,request.destination.z,rooms);
 if(!destination)return{status:"destination_outside_rooms",roomIds:[],portalSteps:[]};
 if(origin.id===destination.id)return{status:"same_room",roomIds:[origin.id],portalSteps:[]};
 const connections=buildRoomConnections(rooms,portals);
 const steps=routeConnections(connections,origin.id,destination.id);
 if(!steps)return{status:"no_open_route",roomIds:[],portalSteps:[]};
 return{
  status:"route_found",
  roomIds:[origin.id,...steps.map(step=>step.toRoomId)],
  portalSteps:steps.map(({fromRoomId,toRoomId,portalId,wallId,openingIndex})=>({fromRoomId,toRoomId,portalId,wallId,openingIndex})),
 };
}

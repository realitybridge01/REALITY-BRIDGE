export interface RoomPoint {x:number;y:number}
export interface SpatialRoom {id:string;key:string;vertices:RoomPoint[];floorZ:number;ceilingZ:number}
export interface RoomPortal {id:string;roomAId:string;roomBId:string;wallId:string;openingIndex:number;openingState:'open'|'closed'}
export interface RoomConnection {fromRoomId:string;toRoomId:string;portalId:string;wallId:string;openingIndex:number}
const MAX_COORDINATE=1_000_000;
const EPSILON=1e-8;
function validRing(vertices:RoomPoint[]):boolean{
 if(!Array.isArray(vertices)||vertices.length<4||vertices.length>129)return false;
 const first=vertices[0],last=vertices[vertices.length-1];
 if(!first||!last||first.x!==last.x||first.y!==last.y)return false;
 let sign=0;
 for(let i=0;i<vertices.length-1;i++){
  const p=vertices[i],q=vertices[i+1],r=vertices[(i+2)%(vertices.length-1)];
  if(!p||!q||!r||![p.x,p.y,q.x,q.y].every(Number.isFinite)||Math.abs(p.x)>MAX_COORDINATE||Math.abs(p.y)>MAX_COORDINATE)return false;
  if(Math.hypot(q.x-p.x,q.y-p.y)<1e-6)return false;
  const cross=(q.x-p.x)*(r.y-q.y)-(q.y-p.y)*(r.x-q.x);
  if(Math.abs(cross)>EPSILON){const next=Math.sign(cross);if(sign&&sign!==next)return false;sign=next;}
 }
 return sign!==0;
}
export function validateSpatialRoom(room:SpatialRoom):void{
 if(!room||typeof room.id!=='string'||!room.id||room.id.length>128||typeof room.key!=='string'||! /^[a-zA-Z0-9_-]{2,96}$/.test(room.key)
  ||!Number.isFinite(room.floorZ)||!Number.isFinite(room.ceilingZ)||room.floorZ>=room.ceilingZ
  ||Math.abs(room.floorZ)>MAX_COORDINATE||Math.abs(room.ceilingZ)>MAX_COORDINATE||!validRing(room.vertices))throw new Error('spatial_room_invalid');
}
export function pointInSpatialRoom(point:RoomPoint,z:number,room:SpatialRoom):boolean{
 validateSpatialRoom(room);if(!Number.isFinite(point.x)||!Number.isFinite(point.y)||!Number.isFinite(z)||z<room.floorZ||z>=room.ceilingZ)return false;
 let inside=false;const ring=room.vertices;
 for(let i=0,j=ring.length-2;i<ring.length-1;j=i++){const a=ring[i],b=ring[j];if(((a.y>point.y)!==(b.y>point.y))&&(point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x))inside=!inside;}
 return inside;
}
export function findSpatialRoom(point:RoomPoint,z:number,rooms:SpatialRoom[]):SpatialRoom|null{
 if(!Array.isArray(rooms)||rooms.length>512)throw new Error('spatial_room_candidate_limit_exceeded');
 const matches=rooms.filter(room=>pointInSpatialRoom(point,z,room));
 if(matches.length>1)throw new Error('spatial_room_geometry_ambiguous');
 return matches[0]??null;
}
export function buildRoomConnections(rooms:SpatialRoom[],portals:RoomPortal[]):RoomConnection[]{
 if(!Array.isArray(rooms)||rooms.length>512||!Array.isArray(portals)||portals.length>2048)throw new Error('spatial_room_graph_limit_exceeded');
 const roomIds=new Set<string>();for(const room of rooms){validateSpatialRoom(room);if(roomIds.has(room.id))throw new Error('spatial_room_duplicate_id');roomIds.add(room.id);}
 const portalIds=new Set<string>(),edges:RoomConnection[]=[];
 for(const portal of portals){
  if(!portal||typeof portal.id!=='string'||!portal.id||portalIds.has(portal.id)||portal.roomAId===portal.roomBId||!roomIds.has(portal.roomAId)||!roomIds.has(portal.roomBId)
   ||typeof portal.wallId!=='string'||!portal.wallId||!Number.isInteger(portal.openingIndex)||portal.openingIndex<0||portal.openingIndex>31
   ||(portal.openingState!=='open'&&portal.openingState!=='closed'))throw new Error('spatial_room_portal_invalid');
  portalIds.add(portal.id);if(portal.openingState!=='open')continue;
  edges.push({fromRoomId:portal.roomAId,toRoomId:portal.roomBId,portalId:portal.id,wallId:portal.wallId,openingIndex:portal.openingIndex});
  edges.push({fromRoomId:portal.roomBId,toRoomId:portal.roomAId,portalId:portal.id,wallId:portal.wallId,openingIndex:portal.openingIndex});
 }
 return edges.sort((a,b)=>a.fromRoomId.localeCompare(b.fromRoomId)||a.toRoomId.localeCompare(b.toRoomId)||a.portalId.localeCompare(b.portalId));
}
export function findRoomPath(connections:RoomConnection[],fromRoomId:string,toRoomId:string):string[]|null{
 if(!Array.isArray(connections)||connections.length>4096||typeof fromRoomId!=='string'||typeof toRoomId!=='string')throw new Error('spatial_room_graph_invalid');
 if(fromRoomId===toRoomId)return[fromRoomId];
 const adjacency=new Map<string,string[]>();for(const edge of connections){if(!edge||typeof edge.fromRoomId!=='string'||typeof edge.toRoomId!=='string')throw new Error('spatial_room_graph_invalid');const list=adjacency.get(edge.fromRoomId)??[];list.push(edge.toRoomId);adjacency.set(edge.fromRoomId,list);}
 const queue=[fromRoomId],previous=new Map<string,string|null>([[fromRoomId,null]]);
 for(let cursor=0;cursor<queue.length&&queue.length<=512;cursor++){const current=queue[cursor];for(const next of (adjacency.get(current)??[]).sort()){if(previous.has(next))continue;previous.set(next,current);if(next===toRoomId){const path=[next];let node:string|null=current;while(node){path.push(node);node=previous.get(node)??null;}return path.reverse();}queue.push(next);if(queue.length>512)throw new Error('spatial_room_graph_limit_exceeded');}}
 return null;
}
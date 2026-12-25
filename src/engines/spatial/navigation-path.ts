import {validateSpatialRoom,type SpatialRoom,type RoomPoint} from "./rooms.js";

export interface SpatialNavigationObstaclePolygon {id:string;vertices:RoomPoint[];minZ:number;maxZ:number}
export interface SpatialNavigationPathOptions {bodyRadiusM?:number;clearanceM?:number}
export interface SpatialNavigationPathRequest {origin:{position:RoomPoint;z:number};destination:{position:RoomPoint;z:number}}
export interface SpatialNavigationPathPlan {
 status:"route_found"|"same_position"|"endpoint_outside_room"|"endpoint_blocked"|"no_path";
 points:RoomPoint[];
 distanceM:number;
 expandedNodes:number;
}
const MAX_OBSTACLES=32,MAX_TOTAL_VERTICES=128,MAX_GRAPH_NODES=130,MAX_COORDINATE=1_000_000,EPS=1e-8;
const DEFAULT_RADIUS=0.38,DEFAULT_CLEARANCE=0.10;
const distance=(a:RoomPoint,b:RoomPoint)=>Math.hypot(a.x-b.x,a.y-b.y);
const cross=(a:RoomPoint,b:RoomPoint,c:RoomPoint)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
function validPoint(p:RoomPoint):boolean{return !!p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.abs(p.x)<=MAX_COORDINATE&&Math.abs(p.y)<=MAX_COORDINATE;}
function inside(point:RoomPoint,ring:RoomPoint[],inclusive=true):boolean{
 let result=false;
 for(let i=0,j=ring.length-2;i<ring.length-1;j=i++){
  const a=ring[j]!,b=ring[i]!,area=cross(a,b,point);
  if(Math.abs(area)<EPS&&point.x>=Math.min(a.x,b.x)-EPS&&point.x<=Math.max(a.x,b.x)+EPS&&point.y>=Math.min(a.y,b.y)-EPS&&point.y<=Math.max(a.y,b.y)+EPS)return inclusive;
  if((a.y>point.y)!==(b.y>point.y)&&point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x)result=!result;
 }
 return result;
}
function properIntersection(a:RoomPoint,b:RoomPoint,c:RoomPoint,d:RoomPoint):boolean{
 const ab1=cross(a,b,c),ab2=cross(a,b,d),cd1=cross(c,d,a),cd2=cross(c,d,b);
 return ((ab1>EPS&&ab2< -EPS)||(ab1< -EPS&&ab2>EPS))&&((cd1>EPS&&cd2< -EPS)||(cd1< -EPS&&cd2>EPS));
}
function polygonArea2(vertices:RoomPoint[]):number{
 let sum=0;for(let i=0;i<vertices.length-1;i++){const a=vertices[i]!,b=vertices[i+1]!;sum+=a.x*b.y-b.x*a.y;}return sum;
}
function validateObstacle(obstacle:SpatialNavigationObstaclePolygon):void{
 if(!obstacle||typeof obstacle.id!=="string"||!obstacle.id||obstacle.id.length>128||!Array.isArray(obstacle.vertices)||obstacle.vertices.length<4||obstacle.vertices.length>129
  ||!Number.isFinite(obstacle.minZ)||!Number.isFinite(obstacle.maxZ)||obstacle.minZ>=obstacle.maxZ)throw new Error("spatial_navigation_obstacle_invalid");
 const ring=obstacle.vertices,first=ring[0],last=ring[ring.length-1];
 if(!first||!last||first.x!==last.x||first.y!==last.y)throw new Error("spatial_navigation_obstacle_invalid");
 let sign=0;
 for(let i=0;i<ring.length-1;i++){
  const a=ring[i]!,b=ring[i+1]!,c=ring[(i+2)%(ring.length-1)]!;
  if(!validPoint(a)||!validPoint(b)||!c||distance(a,b)<1e-6)throw new Error("spatial_navigation_obstacle_invalid");
  const turn=cross(a,b,c);if(Math.abs(turn)>EPS){const next=Math.sign(turn);if(sign&&sign!==next)throw new Error("spatial_navigation_obstacle_invalid");sign=next;}
 }
 if(!sign||Math.abs(polygonArea2(ring))<EPS)throw new Error("spatial_navigation_obstacle_invalid");
}
function lineIntersection(p:RoomPoint,d:RoomPoint,q:RoomPoint,e:RoomPoint):RoomPoint|null{
 const denominator=d.x*e.y-d.y*e.x;if(Math.abs(denominator)<EPS)return null;
 const t=((q.x-p.x)*e.y-(q.y-p.y)*e.x)/denominator;
 const result={x:p.x+t*d.x,y:p.y+t*d.y};return validPoint(result)?result:null;
}
function inflateConvexRing(ring:RoomPoint[],amount:number):RoomPoint[]{
 const points=ring.slice(0,-1),ccw=polygonArea2(ring)>0,result:RoomPoint[]=[];
 for(let i=0;i<points.length;i++){
  const previous=points[(i+points.length-1)%points.length]!,current=points[i]!,next=points[(i+1)%points.length]!;
  const e1={x:current.x-previous.x,y:current.y-previous.y},e2={x:next.x-current.x,y:next.y-current.y};
  const l1=Math.hypot(e1.x,e1.y),l2=Math.hypot(e2.x,e2.y);
  const n1=ccw?{x:e1.y/l1,y:-e1.x/l1}:{x:-e1.y/l1,y:e1.x/l1};
  const n2=ccw?{x:e2.y/l2,y:-e2.x/l2}:{x:-e2.y/l2,y:e2.x/l2};
  const p1={x:current.x+n1.x*amount,y:current.y+n1.y*amount},p2={x:current.x+n2.x*amount,y:current.y+n2.y*amount};
  const intersection=lineIntersection(p1,e1,p2,e2);
  if(!intersection)throw new Error("spatial_navigation_obstacle_offset_invalid");
  result.push(intersection);
 }
 result.push(result[0]!);return result;
}
function blockedSegment(a:RoomPoint,b:RoomPoint,polygons:RoomPoint[][]):boolean{
 const midpoint={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
 for(const ring of polygons){
  if(inside(midpoint,ring,false))return true;
  for(let i=0;i<ring.length-1;i++){
   const c=ring[i]!,d=ring[i+1]!;
   if(properIntersection(a,b,c,d))return true;
   const sharesEndpoint=distance(a,c)<EPS||distance(a,d)<EPS||distance(b,c)<EPS||distance(b,d)<EPS;
   if(!sharesEndpoint&&Math.abs(cross(a,b,c))<EPS&&Math.abs(cross(a,b,d))<EPS)return true;
  }
 }
 return false;
}
function pointBlocked(point:RoomPoint,polygons:RoomPoint[][]):boolean{return polygons.some(ring=>inside(point,ring,true));}

/** Bounded visibility-graph pathfinding inside one convex room, using conservatively inflated convex obstacle footprints. */
export function planSpatialRoomPath(
 room:SpatialRoom,
 obstacles:SpatialNavigationObstaclePolygon[],
 request:SpatialNavigationPathRequest,
 options:SpatialNavigationPathOptions={},
):SpatialNavigationPathPlan{
 validateSpatialRoom(room);
 if(!Array.isArray(obstacles)||obstacles.length>MAX_OBSTACLES)throw new Error("spatial_navigation_obstacle_limit_exceeded");
 const radius=options.bodyRadiusM??DEFAULT_RADIUS,clearance=options.clearanceM??DEFAULT_CLEARANCE;
 if(!Number.isFinite(radius)||radius<=0||radius>2||!Number.isFinite(clearance)||clearance<0||clearance>1)throw new Error("spatial_navigation_path_options_invalid");
 if(!request||!request.origin||!request.destination||!validPoint(request.origin.position)||!validPoint(request.destination.position)
  ||!Number.isFinite(request.origin.z)||!Number.isFinite(request.destination.z))throw new Error("spatial_navigation_path_request_invalid");
 const origin=request.origin.position,destination=request.destination.position;
 if(request.origin.z<room.floorZ||request.origin.z>=room.ceilingZ||request.destination.z<room.floorZ||request.destination.z>=room.ceilingZ
  ||!inside(origin,room.vertices)||!inside(destination,room.vertices))return{status:"endpoint_outside_room",points:[],distanceM:0,expandedNodes:0};
 if(distance(origin,destination)<1e-8)return{status:"same_position",points:[origin],distanceM:0,expandedNodes:0};
 const ids=new Set<string>();let totalVertices=0;const inflated:RoomPoint[][]=[];
 for(const obstacle of obstacles){
  validateObstacle(obstacle);if(ids.has(obstacle.id))throw new Error("spatial_navigation_obstacle_duplicate_id");ids.add(obstacle.id);
  totalVertices+=obstacle.vertices.length-1;if(totalVertices>MAX_TOTAL_VERTICES)throw new Error("spatial_navigation_obstacle_vertex_limit_exceeded");
  const lowestFeet=Math.min(request.origin.z,request.destination.z),highestFeet=Math.max(request.origin.z,request.destination.z);\n  if(lowestFeet+1.75<=obstacle.minZ||highestFeet>=obstacle.maxZ)continue;
  inflated.push(inflateConvexRing(obstacle.vertices,radius+clearance));
 }
 if(pointBlocked(origin,inflated)||pointBlocked(destination,inflated))return{status:"endpoint_blocked",points:[],distanceM:0,expandedNodes:0};
 const nodes:RoomPoint[]=[origin,destination];
 for(const ring of inflated)for(const point of ring.slice(0,-1))if(inside(point,room.vertices))nodes.push(point);
 if(nodes.length>MAX_GRAPH_NODES)throw new Error("spatial_navigation_graph_node_limit_exceeded");
 const count=nodes.length,weights=Array.from({length:count},()=>Array<number>(count).fill(Infinity));
 for(let i=0;i<count;i++)for(let j=i+1;j<count;j++){
  const a=nodes[i]!,b=nodes[j]!;if(!inside(a,room.vertices)||!inside(b,room.vertices)||blockedSegment(a,b,inflated))continue;
  const d=distance(a,b);weights[i][j]=d;weights[j][i]=d;
 }
 const costs=Array<number>(count).fill(Infinity),previous=Array<number>(count).fill(-1),visited=Array<boolean>(count).fill(false);costs[0]=0;
 let expandedNodes=0;
 for(let iteration=0;iteration<count;iteration++){
  let current=-1;
  for(let i=0;i<count;i++)if(!visited[i]&&(current<0||costs[i]!<costs[current]!-EPS||(Math.abs(costs[i]!-costs[current]!)<=EPS&&i<current)))current=i;
  if(current<0||!Number.isFinite(costs[current]!))break;
  if(current===1)break;visited[current]=true;expandedNodes++;
  for(let next=0;next<count;next++){
   const edge=weights[current]![next]!;if(visited[next]||!Number.isFinite(edge))continue;
   const candidate=costs[current]!+edge;
   if(candidate<costs[next]!-EPS||(Math.abs(candidate-costs[next]!)<=EPS&&(previous[next]!<0||current<previous[next]!))){costs[next]=candidate;previous[next]=current;}
  }
 }
 if(!Number.isFinite(costs[1]!))return{status:"no_path",points:[],distanceM:0,expandedNodes};
 const indices:number[]=[];let cursor=1;
 while(cursor!==-1){indices.push(cursor);if(cursor===0)break;cursor=previous[cursor]!;}
 if(indices[indices.length-1]!==0)return{status:"no_path",points:[],distanceM:0,expandedNodes};
 indices.reverse();
 return{status:"route_found",points:indices.map(index=>nodes[index]!),distanceM:costs[1]!,expandedNodes};
}

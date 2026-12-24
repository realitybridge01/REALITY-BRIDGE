export interface GeoPoint {x:number;y:number;}
export interface GeoPolygon {type:"Polygon";coordinates:number[][][];}
const EARTH_RADIUS_M=6378137;
const RAD=Math.PI/180;
export function validateGeographicPoint(latitude:number,longitude:number):boolean{
 return Number.isFinite(latitude)&&latitude>=-90&&latitude<=90&&Number.isFinite(longitude)&&longitude>=-180&&longitude<=180;
}
export function projectWgs84ToLocalMeters(latitude:number,longitude:number,originLatitude:number,originLongitude:number):GeoPoint{
 if(!validateGeographicPoint(latitude,longitude)||!validateGeographicPoint(originLatitude,originLongitude))throw new Error("geographic_coordinate_invalid");
 const dLon=((longitude-originLongitude+540)%360)-180;
 const meanLat=(latitude+originLatitude)/2;
 return{x:dLon*RAD*EARTH_RADIUS_M*Math.cos(meanLat*RAD),y:(latitude-originLatitude)*RAD*EARTH_RADIUS_M};
}
export function validateLocalPolygon(value:unknown):{valid:true;polygon:GeoPolygon}|{valid:false;errors:string[]}{
 const errors:string[]=[];
 if(!value||typeof value!=="object"||Array.isArray(value)){return{valid:false,errors:["geometry_must_be_object"]};}
 const v=value as Record<string,unknown>;
 if(v.type!=="Polygon"||!Array.isArray(v.coordinates)||v.coordinates.length!==1||!Array.isArray(v.coordinates[0])){
  return{valid:false,errors:["only_single_ring_polygon_supported"]};
 }
 const ring=v.coordinates[0] as unknown[];
 if(ring.length<4||ring.length>1000){errors.push("polygon_ring_size_invalid");}
 const points:number[][]=[];
 for(const point of ring){
  if(!Array.isArray(point)||point.length!==2||!point.every(n=>typeof n==="number"&&Number.isFinite(n))){errors.push("polygon_coordinate_invalid");break;}
  const [x,y]=point as number[];
  if(Math.abs(x)>1000000||Math.abs(y)>1000000){errors.push("polygon_coordinate_out_of_bounds");break;}
  points.push([x,y]);
 }
 if(points.length>=4){
  const first=points[0],last=points[points.length-1];
  if(first[0]!==last[0]||first[1]!==last[1])errors.push("polygon_ring_must_be_closed");
  const distinct=new Set(points.slice(0,-1).map(p=>p.join(",")));
  if(distinct.size<3)errors.push("polygon_requires_three_distinct_vertices");
  let twiceArea=0;for(let i=0;i<points.length-1;i++)twiceArea+=points[i][0]*points[i+1][1]-points[i+1][0]*points[i][1];
  if(Math.abs(twiceArea)<1)errors.push("polygon_area_too_small");
 }
 if(errors.length)return{valid:false,errors};
 return{valid:true,polygon:{type:"Polygon",coordinates:[points]}};
}
export function pointInLocalPolygon(point:GeoPoint,polygon:GeoPolygon):boolean{
 const ring=polygon.coordinates[0];let inside=false;
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [xi,yi]=ring[i],[xj,yj]=ring[j];
  const cross=(point.y-yi)*(xj-xi)-(point.x-xi)*(yj-yi);
  const onSegment=Math.abs(cross)<1e-7&&point.x>=Math.min(xi,xj)-1e-7&&point.x<=Math.max(xi,xj)+1e-7&&point.y>=Math.min(yi,yj)-1e-7&&point.y<=Math.max(yi,yj)+1e-7;
  if(onSegment)return true;
  if(((yi>point.y)!==(yj>point.y))&&(point.x<(xj-xi)*(point.y-yi)/(yj-yi)+xi))inside=!inside;
 }
 return inside;
}
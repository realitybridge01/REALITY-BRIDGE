import test from 'node:test';
import assert from 'node:assert/strict';
import {planSpatialRoomPath} from '../dist/engines/spatial/navigation-path.js';
const room={id:'room',key:'room',vertices:[{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10},{x:0,y:0}],floorZ:0,ceilingZ:3};
const request={origin:{position:{x:1,y:5},z:0},destination:{position:{x:9,y:5},z:0}};
const obstacle={id:'pillar',vertices:[{x:4,y:3},{x:6,y:3},{x:6,y:7},{x:4,y:7},{x:4,y:3}],minZ:0,maxZ:2.5};
test('room path planner detours around an inflated convex obstacle',()=>{
 const plan=planSpatialRoomPath(room,[obstacle],request);
 assert.equal(plan.status,'route_found');assert.ok(plan.points.length>=3);assert.ok(plan.distanceM>8);
 assert.ok(plan.points.some(point=>point.y<3||point.y>7));
});
test('room path planner returns a direct route when no obstacle blocks it',()=>{
 const plan=planSpatialRoomPath(room,[],request);
 assert.equal(plan.status,'route_found');assert.equal(plan.points.length,2);assert.ok(Math.abs(plan.distanceM-8)<1e-9);
});
test('room path planner rejects blocked endpoints',()=>{
 const blocked={...request,origin:{position:{x:5,y:5},z:0}};
 assert.equal(planSpatialRoomPath(room,[obstacle],blocked).status,'endpoint_blocked');
});
test('room path planner distinguishes endpoints outside room volume',()=>{
 const outside={...request,destination:{position:{x:11,y:5},z:0}};
 assert.equal(planSpatialRoomPath(room,[],outside).status,'endpoint_outside_room');
});
test('room path planner rejects invalid and excessive obstacle geometry',()=>{
 assert.throws(()=>planSpatialRoomPath(room,[{...obstacle,vertices:[{x:4,y:3},{x:6,y:7},{x:6,y:3},{x:4,y:7},{x:4,y:3}]}],request),/spatial_navigation_obstacle_invalid/);
 assert.throws(()=>planSpatialRoomPath(room,Array.from({length:33},(_,i)=>({...obstacle,id:'p'+i})),request),/spatial_navigation_obstacle_limit_exceeded/);
});
test('room path planner is deterministic for equal geometry',()=>{
 const first=planSpatialRoomPath(room,[obstacle],request),second=planSpatialRoomPath(room,[obstacle],request);
 assert.deepEqual(first,second);
});
test('room path planner enforces the vertical interval of obstacles',()=>{
 const elevated={...request,origin:{position:request.origin.position,z:2.6},destination:{position:request.destination.position,z:2.6}};
 const plan=planSpatialRoomPath(room,[obstacle],elevated);
 assert.equal(plan.status,'route_found');assert.equal(plan.points.length,2);
});

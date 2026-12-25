import test from 'node:test';
import assert from 'node:assert/strict';
import {planSpatialNavigationGeometry} from '../dist/engines/spatial/navigation-geometry.js';
const room=(id,x0,x1)=>({id,key:id,vertices:[{x:x0,y:0},{x:x1,y:0},{x:x1,y:4},{x:x0,y:4},{x:x0,y:0}],floorZ:0,ceilingZ:3});
const rooms=[room('a',0,4),room('b',4,8)];
const portal={id:'door-ab',roomAId:'a',roomBId:'b',wallId:'wall-ab',openingIndex:0,openingState:'open'};
const wall=(start=0.35,end=0.65,state='open')=>({id:'wall-ab',start:{x:4,y:0},end:{x:4,y:4},thickness:0.2,minZ:0,maxZ:2.5,openings:[{start,end,state}]});
const request={origin:{position:{x:2,y:2},z:0},destination:{position:{x:6,y:2},z:0}};
test('geometry planner returns approach, threshold and exit waypoints in portal order',()=>{
 const plan=planSpatialNavigationGeometry(rooms,[portal],[wall()],request);
 assert.equal(plan.status,'route_found');assert.equal(plan.portalSteps.length,1);
 const [approach,threshold,exit]=plan.portalSteps[0].waypoints;
 assert.ok(approach.x<4);assert.equal(threshold.x,4);assert.ok(exit.x>4);
 assert.ok(Math.abs(threshold.y-2)<1e-9);
});
test('geometry planner rejects a portal narrower than the avatar clearance envelope',()=>{
 assert.equal(planSpatialNavigationGeometry(rooms,[portal],[wall(0.45,0.55)],request).status,'portal_too_narrow');
});
test('geometry planner rejects stale closed wall opening geometry',()=>{
 assert.equal(planSpatialNavigationGeometry(rooms,[portal],[wall(0.35,0.65,'closed')],request).status,'portal_closed');
});
test('geometry planner distinguishes a missing wall from an unreachable room',()=>{
 assert.equal(planSpatialNavigationGeometry(rooms,[portal],[],request).status,'portal_geometry_missing');
});
test('geometry planner validates wall geometry and bounded options',()=>{
 assert.throws(()=>planSpatialNavigationGeometry(rooms,[portal],[{...wall(),thickness:NaN}],request),/spatial_navigation_wall_geometry_invalid/);
 assert.throws(()=>planSpatialNavigationGeometry(rooms,[portal],[wall()],request,{bodyRadiusM:0}),/spatial_navigation_geometry_options_invalid/);
});
test('same-room navigation does not require wall geometry',()=>{
 const same={origin:request.origin,destination:{position:{x:3,y:2},z:0}};
 assert.equal(planSpatialNavigationGeometry(rooms,[],[],same).status,'same_room');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {planSpatialNavigationRoute} from '../dist/engines/spatial/navigation-route.js';
const room=(id,x0,x1)=>({id,key:id,vertices:[{x:x0,y:0},{x:x1,y:0},{x:x1,y:4},{x:x0,y:4},{x:x0,y:0}],floorZ:0,ceilingZ:3});
const rooms=[room('a',0,4),room('b',4,8)];
const portal={id:'ab',roomAId:'a',roomBId:'b',wallId:'wall-ab',openingIndex:0,openingState:'open'};
const wall={id:'wall-ab',start:{x:4,y:0},end:{x:4,y:4},thickness:0.2,minZ:0,maxZ:2.5,openings:[{start:0.35,end:0.65,state:'open'}]};
const request={origin:{position:{x:1,y:2},z:0},destination:{position:{x:7,y:2},z:0}};
test('complete route connects interior paths with the portal threshold and exit',()=>{
 const plan=planSpatialNavigationRoute(rooms,[portal],[wall],request);
 assert.equal(plan.status,'route_found');assert.deepEqual(plan.roomIds,['a','b']);assert.equal(plan.roomSegments.length,2);
 assert.ok(plan.roomSegments[0].points[0].x===1);assert.ok(plan.roomSegments[0].points.at(-1).x<4);
 assert.ok(plan.roomSegments[1].points[0].x>4);assert.ok(plan.roomSegments[1].points.at(-1).x===7);
 assert.ok(plan.totalDistanceM>6);
});
test('complete route detours around a supplied room obstacle',()=>{
 const obstacle={id:'table',vertices:[{x:2,y:1},{x:3,y:1},{x:3,y:3},{x:2,y:3},{x:2,y:1}],minZ:0,maxZ:2.5};
 const plan=planSpatialNavigationRoute(rooms,[portal],[wall],request,{obstaclesByRoom:{a:[obstacle]}});
 assert.equal(plan.status,'route_found');assert.ok(plan.roomSegments[0].points.length>2);
});
test('complete route refuses a blocked endpoint instead of inventing a path',()=>{
 const obstacle={id:'block',vertices:[{x:0.5,y:1.5},{x:1.5,y:1.5},{x:1.5,y:2.5},{x:0.5,y:2.5},{x:0.5,y:1.5}],minZ:0,maxZ:2.5};
 assert.equal(planSpatialNavigationRoute(rooms,[portal],[wall],request,{obstaclesByRoom:{a:[obstacle]}}).status,'endpoint_blocked');
});
test('same-room route uses the interior pathfinder without requiring portals',()=>{
 const plan=planSpatialNavigationRoute(rooms,[],[],{origin:request.origin,destination:{position:{x:3,y:2},z:0}});
 assert.equal(plan.status,'same_room');assert.equal(plan.roomSegments.length,1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {planSpatialNavigation} from '../dist/engines/spatial/navigation.js';
const room=(id,x0,x1)=>({id,key:id,vertices:[{x:x0,y:0},{x:x1,y:0},{x:x1,y:4},{x:x0,y:4},{x:x0,y:0}],floorZ:0,ceilingZ:3});
const endpoint=x=>({position:{x,y:2},z:1});
const rooms=[room('a',0,4),room('b',5,9),room('c',10,14)];
const portal=(id,a,b,state='open')=>({id,roomAId:a,roomBId:b,wallId:`wall-${id}`,openingIndex:0,openingState:state});
test('navigation resolves origin, destination and exact open portal steps',()=>{
 const plan=planSpatialNavigation(rooms,[portal('ab','a','b'),portal('bc','b','c')],{origin:endpoint(2),destination:endpoint(12)});
 assert.equal(plan.status,'route_found');assert.deepEqual(plan.roomIds,['a','b','c']);
 assert.deepEqual(plan.portalSteps.map(step=>step.portalId),['ab','bc']);
});
test('navigation returns same-room without requiring a portal',()=>{
 const plan=planSpatialNavigation(rooms,[],{origin:endpoint(1),destination:endpoint(3)});
 assert.equal(plan.status,'same_room');assert.deepEqual(plan.roomIds,['a']);assert.deepEqual(plan.portalSteps,[]);
});
test('navigation distinguishes endpoints outside all room volumes',()=>{
 assert.equal(planSpatialNavigation(rooms,[],{origin:endpoint(20),destination:endpoint(2)}).status,'origin_outside_rooms');
 assert.equal(planSpatialNavigation(rooms,[],{origin:endpoint(2),destination:endpoint(20)}).status,'destination_outside_rooms');
});
test('closing a portal invalidates the route and an alternate open route is selected',()=>{
 const portals=[portal('ab','a','b','closed'),portal('ac','a','c'),portal('cb','c','b')];
 const plan=planSpatialNavigation(rooms,portals,{origin:endpoint(2),destination:endpoint(7)});
 assert.equal(plan.status,'route_found');assert.deepEqual(plan.roomIds,['a','c','b']);assert.deepEqual(plan.portalSteps.map(step=>step.portalId),['ac','cb']);
});
test('navigation reports no route when every connecting portal is closed',()=>{
 const plan=planSpatialNavigation(rooms,[portal('ab','a','b','closed')],{origin:endpoint(2),destination:endpoint(7)});
 assert.equal(plan.status,'no_open_route');
});
test('navigation rejects oversized room and portal inputs',()=>{
 assert.throws(()=>planSpatialNavigation(Array.from({length:513},(_,i)=>room(String(i),i*2,i*2+1)),[],{origin:endpoint(1),destination:endpoint(3)}),/spatial_navigation_input_limit_exceeded/);
});

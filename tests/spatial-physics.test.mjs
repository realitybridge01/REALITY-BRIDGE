import test from "node:test";
import assert from "node:assert/strict";
import {resolveBodyCollisions,COLLISION_BROADPHASE_RADIUS_METERS,COLLISION_BROADPHASE_VERTICAL_METERS} from "../dist/engines/spatial/physics.js";

test("body collision resolves overlap and reports shoulder contact",()=>{
 const result=resolveBodyCollisions(
  {x:0,y:0,z:0},
  {x:0.7,y:0,z:0},
  [{id:"other",position:{x:0,y:0,z:0}}],
  "self",
 );
 assert.ok(Math.hypot(result.position.x,result.position.y)>=0.775);
 assert.equal(result.contacts.length,1);
 assert.equal(result.contacts[0].kind,"shoulder_brush");
});

test("body collision reports stronger body impact for deep overlap",()=>{
 const result=resolveBodyCollisions(
  {x:0,y:0,z:0},
  {x:0.1,y:0,z:0},
  [{id:"other",position:{x:0,y:0,z:0}}],
  "self",
 );
 assert.equal(result.contacts[0].kind,"body_collision");
});

test("bodies on separate vertical levels do not collide",()=>{
 const result=resolveBodyCollisions(
  {x:0,y:0,z:0},
  {x:0.1,y:0,z:0},
  [{id:"other",position:{x:0,y:0,z:2}}],
  "self",
 );
 assert.equal(result.contacts.length,0);
 assert.equal(result.position.x,0.1);
});

test("collision resolution is deterministic regardless of input order",()=>{
 const bodies=[
  {id:"b",position:{x:0.3,y:0,z:0}},
  {id:"a",position:{x:-0.3,y:0,z:0}},
 ];
 const a=resolveBodyCollisions({x:0,y:0,z:0},{x:0,y:0,z:0},bodies,"self");
 const b=resolveBodyCollisions({x:0,y:0,z:0},{x:0,y:0,z:0},[...bodies].reverse(),"self");
 assert.deepEqual(a.position,b.position);
});

test("moving avatar transfers bounded momentum to the contacted virtual body",()=>{
 const result=resolveBodyCollisions(
  {x:-1,y:0,z:0},
  {x:0.4,y:0,z:0},
  [{id:"other",position:{x:0,y:0,z:0}}],
  "self",
 );
 assert.equal(result.displacements.length,1);
 assert.equal(result.displacements[0].otherMembershipId,"other");
 assert.ok(result.displacements[0].to.x<0);
 assert.ok(result.displacements[0].distance<=0.12);
});

test("a body is not displaced into a third body",()=>{
 const result=resolveBodyCollisions(
  {x:-1,y:0,z:0},
  {x:0.4,y:0,z:0},
  [
   {id:"other",position:{x:0,y:0,z:0}},
   {id:"third",position:{x:-0.86,y:0,z:0}},
  ],
  "self",
 );
 assert.equal(result.displacements.some(item=>item.otherMembershipId==="other"),false);
});

test("stationary overlap resolution does not invent a push impulse",()=>{
 const result=resolveBodyCollisions(
  {x:0.1,y:0,z:0},
  {x:0.1,y:0,z:0},
  [{id:"other",position:{x:0,y:0,z:0}}],
  "self",
 );
 assert.equal(result.displacements.length,0);
});


test("collision resolution rejects non-finite and out-of-range positions",()=>{
 assert.throws(()=>resolveBodyCollisions({x:0,y:0,z:0},{x:NaN,y:0,z:0},[],"self"),/invalid_collision_input/);
 assert.throws(()=>resolveBodyCollisions({x:0,y:0,z:Infinity},{x:0,y:0,z:0},[],"self"),/invalid_collision_input/);
 assert.throws(()=>resolveBodyCollisions({x:0,y:0,z:0},{x:1000001,y:0,z:0},[],"self"),/invalid_collision_input/);
});

test("collision resolution rejects invalid nearby bodies and duplicate identifiers",()=>{
 assert.throws(()=>resolveBodyCollisions({x:0,y:0,z:0},{x:0,y:0,z:0},[{id:"other",position:{x:NaN,y:0,z:0}}],"self"),/invalid_collision_input/);
 assert.throws(()=>resolveBodyCollisions({x:0,y:0,z:0},{x:0,y:0,z:0},[
  {id:"other",position:{x:0,y:0,z:0}},
  {id:"other",position:{x:1,y:0,z:0}},
 ],"self"),/invalid_collision_input/);
});

test("collision resolution enforces a bounded nearby-body workload",()=>{
 const nearby=Array.from({length:257},(_,index)=>({id:"body-"+index,position:{x:index+1,y:0,z:0}}));
 assert.throws(()=>resolveBodyCollisions({x:0,y:0,z:0},{x:0,y:0,z:0},nearby,"self"),/invalid_collision_input/);
});

test("collision resolution accepts the maximum bounded nearby-body workload",()=>{
 const nearby=Array.from({length:256},(_,index)=>({id:"body-"+index,position:{x:1000+index,y:0,z:0}}));
 const result=resolveBodyCollisions({x:0,y:0,z:0},{x:0,y:0,z:0},nearby,"self");
 assert.deepEqual(result.contacts,[]);
 assert.deepEqual(result.displacements,[]);
});


test("collision broadphase covers the full third-body displacement envelope",()=>{
 assert.ok(COLLISION_BROADPHASE_RADIUS_METERS>=1.68);
 assert.ok(COLLISION_BROADPHASE_VERTICAL_METERS>=3.5);
 const result=resolveBodyCollisions(
  {x:-1,y:0,z:0},
  {x:0.4,y:0,z:0},
  [
   {id:"other",position:{x:0,y:0,z:0}},
   {id:"third",position:{x:-0.86,y:0,z:0}},
  ],
  "self",
 );
 assert.equal(result.displacements.some(item=>item.otherMembershipId==="other"),false);
});


test("collision transfers bounded displacement through a two-body push chain",()=>{
 const result=resolveBodyCollisions(
  {x:-1,y:0,z:0},
  {x:0.4,y:0,z:0},
  [
   {id:"target",position:{x:0,y:0,z:0}},
   {id:"second",position:{x:-0.85,y:0,z:0}},
  ],
  "actor",
 );
 const target=result.displacements.find(item=>item.otherMembershipId==="target");
 const second=result.displacements.find(item=>item.otherMembershipId==="second");
 assert.ok(target);
 assert.ok(second);
 assert.ok(target.to.x<target.from.x);
 assert.ok(second.to.x<second.from.x);
 assert.ok(target.distance<=0.12);
 assert.ok(second.distance<=0.12);
 assert.ok(Math.hypot(target.to.x-second.to.x,target.to.y-second.to.y)>=0.775-1e-6);
});

test("collision push chain propagates through multiple bodies deterministically",()=>{
 const bodies=[
  {id:"target",position:{x:0,y:0,z:0}},
  {id:"second",position:{x:-0.85,y:0,z:0}},
  {id:"third",position:{x:-1.62,y:0,z:0}},
 ];
 const a=resolveBodyCollisions({x:-1,y:0,z:0},{x:0.4,y:0,z:0},bodies,"actor");
 const b=resolveBodyCollisions({x:-1,y:0,z:0},{x:0.4,y:0,z:0},[...bodies].reverse(),"actor");
 assert.deepEqual(a.displacements,b.displacements);
 assert.ok(a.displacements.some(item=>item.otherMembershipId==="third"));
 for(let i=0;i<a.displacements.length;i+=1){
  for(let j=i+1;j<a.displacements.length;j+=1){
   assert.ok(Math.hypot(a.displacements[i].to.x-a.displacements[j].to.x,a.displacements[i].to.y-a.displacements[j].to.y)>=0.775-1e-6);
  }
 }
});


test("final push-chain arrangement keeps actor and displaced bodies separated",()=>{
 const result=resolveBodyCollisions(
  {x:-1,y:0,z:0},
  {x:0.4,y:0,z:0},
  [
   {id:"target",position:{x:0,y:0,z:0}},
   {id:"second",position:{x:-0.85,y:0,z:0}},
   {id:"third",position:{x:-1.62,y:0,z:0}},
  ],
  "actor",
 );
 const finalBodies=result.displacements.map(item=>item.to);
 for(const body of finalBodies){
  assert.ok(Math.hypot(result.position.x-body.x,result.position.y-body.y)>=0.775-1e-6);
 }
 for(let i=0;i<finalBodies.length;i+=1){
  for(let j=i+1;j<finalBodies.length;j+=1){
   assert.ok(Math.hypot(finalBodies[i].x-finalBodies[j].x,finalBodies[i].y-finalBodies[j].y)>=0.775-1e-6);
  }
 }
});

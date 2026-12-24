import test from "node:test";
import assert from "node:assert/strict";
import {resolveBodyCollisions} from "../dist/engines/spatial/physics.js";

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

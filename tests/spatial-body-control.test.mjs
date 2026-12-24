import test from "node:test";
import assert from "node:assert/strict";
import {constrainBodyLocomotion} from "../dist/engines/spatial/balance.js";

test("fallen and recovering bodies cannot move",()=>{
 const current={x:0,y:0,z:0},next={x:1,y:0,z:0};
 assert.throws(()=>constrainBodyLocomotion("fallen",current,next,"walking"),/body_recovery_in_progress/);
 assert.throws(()=>constrainBodyLocomotion("recovering",current,next,"walking"),/body_recovery_in_progress/);
});

test("staggering caps each movement step and downgrades running",()=>{
 const result=constrainBodyLocomotion("staggering",{x:0,y:0,z:0},{x:1,y:0,z:0},"running");
 assert.equal(result.motionState,"walking");
 assert.ok(Math.abs(result.position.x-0.35)<1e-9);
 assert.equal(result.position.y,0);
});

test("standing preserves normal movement",()=>{
 const proposed={x:0.9,y:0.2,z:0};
 const result=constrainBodyLocomotion("standing",{x:0,y:0,z:0},proposed,"running");
 assert.deepEqual(result,{position:proposed,motionState:"running"});
});

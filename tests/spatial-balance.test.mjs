import test from "node:test";
import assert from "node:assert/strict";
import {calculateBodyBalanceResponse} from "../dist/engines/spatial/balance.js";

test("light shoulder contact preserves standing balance",()=>{
 const response=calculateBodyBalanceResponse(0.04,0.05,{x:1,y:0});
 assert.equal(response.state,"standing");
 assert.equal(response.durationMs,0);
 assert.ok(response.balance>0.9);
});

test("meaningful impact causes a bounded stagger and recovery window",()=>{
 const response=calculateBodyBalanceResponse(0.22,0.45,{x:1,y:0});
 assert.equal(response.state,"staggering");
 assert.ok(response.durationMs>=380&&response.durationMs<=900);
 assert.ok(response.balance>=0&&response.balance<1);
 assert.ok(Math.abs(response.impulse.x)<=1);
});

test("a fall requires both deep penetration and substantial approach",()=>{
 const slow=calculateBodyBalanceResponse(0.7,0.2,{x:1,y:0});
 const fast=calculateBodyBalanceResponse(0.7,1.2,{x:1,y:0});
 assert.notEqual(slow.state,"fallen");
 assert.equal(fast.state,"fallen");
 assert.equal(fast.durationMs,1800);
});

test("invalid measurements cannot create unbounded impulses",()=>{
 const response=calculateBodyBalanceResponse(Infinity,NaN,{x:0,y:0});
 assert.equal(response.state,"standing");
 assert.deepEqual(response.impulse,{x:0,y:0});
});


import {assertRemoteMovementEnvelope} from "../dist/engines/spatial/balance.js";

test("remote walking and running respect separate server-clock speed envelopes",()=>{
 const now=10000,previous= new Date(now-500);
 assert.doesNotThrow(()=>assertRemoteMovementEnvelope({x:0,y:0,z:0},{x:1.1,y:0,z:0},"walking",previous,now));
 assert.doesNotThrow(()=>assertRemoteMovementEnvelope({x:0,y:0,z:0},{x:3.2,y:0,z:0},"running",previous,now));
 assert.throws(()=>assertRemoteMovementEnvelope({x:0,y:0,z:0},{x:2,y:0,z:0},"walking",previous,now),/spatial_movement_rate_exceeded/);
});

test("remote movement rejects excessive vertical displacement",()=>{
 assert.throws(()=>assertRemoteMovementEnvelope({x:0,y:0,z:0},{x:0,y:0,z:2},"walking",new Date(9500),10000),/spatial_movement_rate_exceeded/);
});

test("remote movement rejects unsupported vehicle mode",()=>{
 assert.throws(()=>assertRemoteMovementEnvelope({x:0,y:0,z:0},{x:1,y:0,z:0},"vehicle",new Date(9500),10000),/spatial_vehicle_motion_unavailable/);
});

test("remote movement requires resynchronization after a long update gap",()=>{
 assert.throws(()=>assertRemoteMovementEnvelope({x:0,y:0,z:0},{x:0.1,y:0,z:0},"walking",new Date(7000),10000),/spatial_movement_resync_required/);
});

test("remote movement rejects invalid or future server timestamps",()=>{
 assert.throws(()=>assertRemoteMovementEnvelope({x:0,y:0,z:0},{x:0,y:0,z:0},"walking","invalid",10000),/spatial_movement_measurement_invalid/);
 assert.throws(()=>assertRemoteMovementEnvelope({x:0,y:0,z:0},{x:0,y:0,z:0},"walking",new Date(11000),10000),/spatial_movement_measurement_invalid/);
});

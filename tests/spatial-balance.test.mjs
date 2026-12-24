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

import test from "node:test";
import assert from "node:assert/strict";
import {evaluateSupportStability, evaluateServerBodyStability, supportPolygonForMotion} from "../dist/engines/spatial/dynamics.js";

const feet=[{x:-0.18,y:-0.12},{x:0.18,y:-0.12},{x:0.18,y:0.12},{x:-0.18,y:0.12}];
const base={supportPolygon:feet,centerOfMass:{x:0,y:0},velocity:{x:0,y:0},impulse:{x:0,y:0},massKg:75,centerOfMassHeightM:0.95};

test("centered center of mass is stable inside the support polygon",()=>{
 const result=evaluateSupportStability(base);
 assert.equal(result.insideSupport,true);
 assert.equal(result.state,"standing");
 assert.ok(result.stabilityMarginM>0.1);
});

test("an impulse shifts the projected center of mass toward the edge",()=>{
 const result=evaluateSupportStability({...base,impulse:{x:30,y:0}});
 assert.ok(result.projectedCenterOfMass.x>0);
 assert.ok(result.stabilityMarginM<0.18);
 assert.equal(result.state,"staggering");
});

test("a projected center of mass outside the support polygon is classified as fallen",()=>{
 const result=evaluateSupportStability({...base,velocity:{x:2.5,y:0}});
 assert.equal(result.insideSupport,false);
 assert.equal(result.state,"fallen");
 assert.ok(result.stabilityMarginM<0);
});

test("polygon winding direction does not change the result",()=>{
 const forward=evaluateSupportStability(base);
 const reverse=evaluateSupportStability({...base,supportPolygon:[...feet].reverse()});
 assert.equal(forward.insideSupport,reverse.insideSupport);
 assert.ok(Math.abs(forward.stabilityMarginM-reverse.stabilityMarginM)<1e-9);
});

test("invalid mass, geometry and non-finite vectors are rejected",()=>{
 assert.throws(()=>evaluateSupportStability({...base,massKg:0}),/invalid_support_stability_input/);
 assert.throws(()=>evaluateSupportStability({...base,supportPolygon:[{x:0,y:0},{x:0,y:0},{x:0,y:0}]}),/invalid_support_polygon/);
 assert.throws(()=>evaluateSupportStability({...base,impulse:{x:Infinity,y:0}}),/invalid_support_stability_input/);
 assert.throws(()=>evaluateSupportStability({...base,supportPolygon:[{x:-.2,y:-.2},{x:.2,y:-.2},{x:0,y:0},{x:.2,y:.2},{x:-.2,y:.2}]}),/invalid_support_polygon/);
});


test("server derives support geometry from locomotion state",()=>{
 const standing=supportPolygonForMotion("stationary");
 const walking=supportPolygonForMotion("walking");
 const running=supportPolygonForMotion("running");
 assert.equal(standing.length,4);
 assert.ok(Math.abs(standing[0].x)>Math.abs(running[0].x));
 assert.ok(Math.abs(standing[0].y)>Math.abs(running[0].y));
});

test("server stability evaluator applies its own support polygon",()=>{
 const result=evaluateServerBodyStability({motionState:"stationary",centerOfMass:{x:0,y:0},velocity:{x:0,y:0},impulse:{x:0,y:0},massKg:75,centerOfMassHeightM:0.95});
 assert.equal(result.state,"standing");
 assert.equal(result.insideSupport,true);
});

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


import {evaluateContactBodyStability} from "../dist/engines/spatial/dynamics.js";

test("contact stability is evaluated independently in each avatar's local frame",()=>{
 const actor=evaluateContactBodyStability({
  velocityWorld:{x:2.5,y:0},impulseWorld:{x:18,y:0},yawRadians:0,
  motionState:"running",baseState:"standing",baseBalance:1,baseDurationMs:0,
 });
 const counterpart=evaluateContactBodyStability({
  velocityWorld:{x:0,y:0},impulseWorld:{x:-18,y:0},yawRadians:Math.PI/2,
  motionState:"stationary",baseState:"standing",baseBalance:1,baseDurationMs:0,
 });
 assert.notEqual(actor.state,counterpart.state);
 assert.ok(actor.stabilityMarginM<counterpart.stabilityMarginM);
});

test("contact stability rejects non-finite orientation and out-of-range balance",()=>{
 const base={velocityWorld:{x:0,y:0},impulseWorld:{x:0,y:0},yawRadians:0,
  motionState:"stationary",baseState:"standing",baseBalance:1,baseDurationMs:0};
 assert.throws(()=>evaluateContactBodyStability({...base,yawRadians:Infinity}),/invalid_contact_body_stability_input/);
 assert.throws(()=>evaluateContactBodyStability({...base,baseBalance:2}),/invalid_contact_body_stability_input/);
});


import {buildArticulatedBodyPose,constrainTwoBoneTarget} from "../dist/engines/spatial/dynamics.js";

test("server articulated poses are bounded and distinguish fall from recovery",()=>{
 const impulseWorld={x:16,y:4};
 const fallen=buildArticulatedBodyPose({state:"fallen",balance:0.2,impulseWorld,yawRadians:0,rootPosition:{x:10,y:20}});
 const recovering=buildArticulatedBodyPose({state:"recovering",balance:0.45,impulseWorld,yawRadians:0,rootPosition:{x:10,y:20}});
 const staggering=buildArticulatedBodyPose({state:"staggering",balance:0.72,impulseWorld,yawRadians:Math.PI/2,rootPosition:{x:10,y:20}});
 const standing=buildArticulatedBodyPose({state:"standing",balance:1,impulseWorld:{x:0,y:0},yawRadians:0,rootPosition:{x:10,y:20},handAnchors:fallen.handAnchors});
 assert.ok(fallen.rootDrop>recovering.rootDrop);
 assert.ok(recovering.rootDrop>staggering.rootDrop);
 assert.ok(recovering.rootDrop>standing.rootDrop);
 assert.ok(fallen.leftKneeFlex>recovering.leftKneeFlex);
 assert.equal(fallen.handSupport,1);
 assert.ok(fallen.footContactWeight>0&&fallen.footContactWeight<recovering.footContactWeight);
 assert.equal(standing.footContactWeight,0);
 assert.ok(fallen.leftHandLoad>0&&fallen.rightHandLoad>0);
 assert.ok(fallen.leftLegLoad<recovering.leftLegLoad);
 assert.ok(fallen.rightLegLoad<recovering.rightLegLoad);
 assert.ok(recovering.leftHandLoad<fallen.leftHandLoad||recovering.rightHandLoad<fallen.rightHandLoad);
 assert.ok(Math.abs(fallen.supportShiftX)<=0.12&&Math.abs(recovering.supportShiftX)<=0.12);
 assert.ok(recovering.handSupport>0&&recovering.handSupport<fallen.handSupport);
 assert.equal(staggering.handSupport,0);
 assert.equal(standing.handSupport,0);
 assert.ok(Math.abs(fallen.handReach)<=0.45);
 for(const pose of [fallen,recovering,staggering,standing])for(const [key,value] of Object.entries(pose))if(key!=="handAnchors")assert.ok(Number.isFinite(value));
  assert.ok(fallen.handAnchors&&recovering.handAnchors);
  assert.deepEqual(recovering.handAnchors,fallen.handAnchors);
  assert.ok(fallen.handAnchors.feet);
  assert.deepEqual(recovering.handAnchors.feet,fallen.handAnchors.feet);
  assert.notEqual(fallen.handAnchors.feet.left.x,fallen.handAnchors.feet.right.x);
  const legacyHandAnchors={left:fallen.handAnchors.left,right:fallen.handAnchors.right};
  const legacyRecovery=buildArticulatedBodyPose({state:"recovering",balance:0.45,impulseWorld,yawRadians:0,rootPosition:{x:30,y:40},handAnchors:legacyHandAnchors});
  assert.deepEqual(legacyRecovery.handAnchors.left,legacyHandAnchors.left);
  assert.deepEqual(legacyRecovery.handAnchors.right,legacyHandAnchors.right);
  assert.ok(legacyRecovery.handAnchors.feet);
  assert.notEqual(legacyRecovery.handAnchors.feet.left.x,legacyRecovery.handAnchors.feet.right.x);
 const movedRoot=buildArticulatedBodyPose({state:"fallen",balance:0.2,impulseWorld,yawRadians:0,rootPosition:{x:900,y:900},handAnchors:fallen.handAnchors});
 assert.deepEqual(movedRoot.handAnchors,fallen.handAnchors);
 assert.ok(Number.isFinite(movedRoot.handAnchors.feet.left.z));
 const invalidStored=buildArticulatedBodyPose({state:"fallen",balance:0.2,impulseWorld,yawRadians:0,rootPosition:{x:10,y:20},handAnchors:{left:{elbow:{x:1e9,z:0},wrist:{x:0,z:0}},right:{elbow:{x:0,z:0},wrist:{x:0,z:0}}}});
 assert.deepEqual(invalidStored.handAnchors,fallen.handAnchors);
  assert.equal(standing.handAnchors,null);
  assert.equal(standing.leftHandLoad,0);
  assert.equal(standing.rightHandLoad,0);
  assert.equal(standing.leftLegLoad,1);
  assert.equal(standing.rightLegLoad,1);
  assert.ok(Number.isFinite(fallen.handAnchors.left.wrist.x)&&Number.isFinite(fallen.handAnchors.right.wrist.z));
  assert.notEqual(fallen.handAnchors.left.wrist.x,fallen.handAnchors.right.wrist.x);
 const rotated=buildArticulatedBodyPose({state:"fallen",balance:0.2,impulseWorld,yawRadians:Math.PI/2,rootPosition:{x:10,y:20}});
 assert.ok(rotated.handAnchors);
 assert.notEqual(rotated.handAnchors.left.wrist.z,rotated.handAnchors.right.wrist.z);
 assert.ok(fallen.rootDrop<=0.7);
 assert.ok(Math.abs(fallen.torsoPitch)<=1.2);
});

test("server articulated pose rejects invalid physical inputs",()=>{
 assert.throws(()=>buildArticulatedBodyPose({state:"fallen",balance:2,impulseWorld:{x:0,y:0},yawRadians:0}),/invalid_articulated_pose_input/);
 assert.throws(()=>buildArticulatedBodyPose({state:"fallen",balance:0.5,impulseWorld:{x:Infinity,y:0},yawRadians:0}),/invalid_articulated_pose_input/);
});


test("two-bone support targets remain reachable and above the floor",()=>{
 const root={x:0,y:1.17,z:0};
 const target=constrainTwoBoneTarget(root,{x:4,y:-2,z:0},0.31,0.30,0.105);
 const distance=Math.hypot(target.x-root.x,target.y-root.y,target.z-root.z);
 assert.ok(target.y>=0.105);
 assert.ok(distance<=0.31+0.30);
 assert.ok(distance>=Math.abs(0.31-0.30));
 const near=constrainTwoBoneTarget(root,{x:0,y:1.16,z:0},0.31,0.30,0.105);
 const nearDistance=Math.hypot(near.x-root.x,near.y-root.y,near.z-root.z);
 assert.ok(nearDistance>=Math.abs(0.31-0.30));
 assert.throws(()=>constrainTwoBoneTarget(root,{x:0,y:0,z:0},0,0.3),/invalid_two_bone_constraint_input/);
 assert.throws(()=>constrainTwoBoneTarget(root,{x:Infinity,y:0,z:0},0.31,0.3),/invalid_two_bone_constraint_input/);
});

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


test("static obstacle prevents avatar penetration without being displaced",()=>{
 const obstacle={id:"wall-post",position:{x:0,y:0,z:0},radius:0.5,minZ:0,maxZ:2.5};
 const result=resolveBodyCollisions(
  {x:-2,y:0,z:0},
  {x:0.2,y:0,z:0},
  [],
  "actor",
  [obstacle],
 );
 assert.ok(result.position.x<=-0.88);
 assert.deepEqual(result.displacements,[]);
 assert.deepEqual(result.contacts,[]);
});

test("static obstacle blocks a push chain instead of allowing bodies through it",()=>{
 const result=resolveBodyCollisions(
  {x:-1,y:0,z:0},
  {x:0.4,y:0,z:0},
  [{id:"target",position:{x:0,y:0,z:0}}],
  "actor",
  [{id:"fixed-wall",position:{x:-0.65,y:0,z:0},radius:0.2,minZ:0,maxZ:2.5}],
 );
 assert.equal(result.displacements.length,0);
});

test("static obstacle does not block bodies outside its vertical interval",()=>{
 const result=resolveBodyCollisions(
  {x:-1,y:0,z:3},
  {x:0.2,y:0,z:3},
  [],
  "actor",
  [{id:"low-obstacle",position:{x:0,y:0,z:0},radius:0.5,minZ:0,maxZ:2}],
 );
 assert.equal(result.position.x,0.2);
});

test("static obstacle definitions reject invalid dimensions",()=>{
 assert.throws(()=>resolveBodyCollisions(
  {x:0,y:0,z:0},{x:0,y:0,z:0},[],"actor",
  [{id:"bad",position:{x:0,y:0,z:0},radius:-1,minZ:0,maxZ:2}],
 ),/invalid_collision_input/);
});

const solidPolygon={id:"building-footprint",vertices:[
 {x:0,y:0},{x:2,y:0},{x:2,y:2},{x:0,y:2},{x:0,y:0},
],minZ:0,maxZ:3};

test("static convex polygon footprint prevents avatar entry",()=>{
 const result=resolveBodyCollisions(
  {x:-1,y:1,z:0},{x:0.5,y:1,z:0},[],"actor",[],[solidPolygon],
 );
 assert.ok(result.position.x<=-0.395+1e-6);
});

test("static polygon collision prevents tunneling across the full footprint",()=>{
 const result=resolveBodyCollisions(
  {x:-1,y:1,z:0},{x:3,y:1,z:0},[],"actor",[],[solidPolygon],
 );
 assert.ok(result.position.x<0);
 assert.ok(result.position.x<=-0.395+1e-6);
});

test("static polygon allows movement above its vertical interval",()=>{
 const result=resolveBodyCollisions(
  {x:-1,y:1,z:4},{x:1,y:1,z:4},[],"actor",[],[solidPolygon],
 );
 assert.equal(result.position.x,1);
});

test("static polygon blocks a push-chain destination",()=>{
 const result=resolveBodyCollisions(
  {x:-1,y:1,z:0},{x:0.4,y:1,z:0},
  [{id:"target",position:{x:0,y:1,z:0}}],"actor",[],[
   {id:"solid",vertices:[
    {x:-0.7,y:0},{x:0.7,y:0},{x:0.7,y:2},{x:-0.7,y:2},{x:-0.7,y:0},
   ],minZ:0,maxZ:3},
  ],
 );
 assert.equal(result.displacements.length,0);
});

test("static polygon rejects concave and open rings",()=>{
 const concave={id:"concave",vertices:[
  {x:0,y:0},{x:2,y:0},{x:1,y:1},{x:2,y:2},{x:0,y:2},{x:0,y:0},
 ],minZ:0,maxZ:3};
 assert.throws(()=>resolveBodyCollisions(
  {x:-1,y:1,z:0},{x:0,y:1,z:0},[],"actor",[],[concave],
 ),/invalid_collision_input/);
 assert.throws(()=>resolveBodyCollisions(
  {x:-1,y:1,z:0},{x:0,y:1,z:0},[],"actor",[],[
   {...solidPolygon,vertices:solidPolygon.vertices.slice(0,-1)},
  ],
 ),/invalid_collision_input/);
});
const portalWall={id:'partition',start:{x:0,y:-3},end:{x:0,y:3},thickness:0.1,minZ:0,maxZ:2.5,openings:[{start:0.4,end:0.6,state:'open'}]};
test('avatar can cross a wall through an open portal',()=>{
 const result=resolveBodyCollisions({x:-1,y:0,z:0},{x:1,y:0,z:0},[],'actor',[],[],[portalWall]);
 assert.equal(result.position.x,1);
});
test('closed portal blocks movement through a wall',()=>{
 const wall={...portalWall,openings:[{start:0.4,end:0.6,state:'closed'}]};
 const result=resolveBodyCollisions({x:-1,y:0,z:0},{x:1,y:0,z:0},[],'actor',[],[],[wall]);
 assert.ok(result.position.x<0);
 assert.ok(result.position.x<=-0.445+1e-6);
});
test('wall collision respects vertical clearance',()=>{
 const result=resolveBodyCollisions({x:-1,y:0,z:3},{x:1,y:0,z:3},[],'actor',[],[],[{...portalWall,openings:[]}]);
 assert.equal(result.position.x,1);
});
test('wall portal intervals reject invalid or overlapping ranges',()=>{
 assert.throws(()=>resolveBodyCollisions({x:-1,y:0,z:0},{x:1,y:0,z:0},[],'actor',[],[],[{...portalWall,openings:[{start:0.2,end:0.7,state:'open'},{start:0.6,end:0.8,state:'open'}]}]),/invalid_collision_input/);
});
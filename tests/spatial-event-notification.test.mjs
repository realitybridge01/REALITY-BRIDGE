import test from "node:test";
import assert from "node:assert/strict";
import {parseSpatialEventNotification, dispatchSpatialEventNotification, wakeSpatialWorldDispatchers} from "../dist/engines/spatial/event-notification.js";

test("accepts a valid world and durable cursor",()=>{
 assert.deepEqual(parseSpatialEventNotification(JSON.stringify({worldId:"123e4567-e89b-42d3-a456-426614174000",cursor:"90071992547409931"})),{worldId:"123e4567-e89b-42d3-a456-426614174000",cursor:"90071992547409931"});
});
test("rejects malformed JSON and invalid identifiers",()=>{
 assert.equal(parseSpatialEventNotification("{"),null);
 assert.equal(parseSpatialEventNotification(JSON.stringify({worldId:"not-a-uuid",cursor:"1"})),null);
 assert.equal(parseSpatialEventNotification(JSON.stringify({worldId:"123e4567-e89b-42d3-a456-426614174000",cursor:"-1"})),null);
 assert.equal(parseSpatialEventNotification(JSON.stringify({worldId:"123e4567-e89b-42d3-a456-426614174000",cursor:1})),null);
});

test("dispatches each valid notification only to its own world callback",()=>{
 const worldA="123e4567-e89b-42d3-a456-426614174000";
 const worldB="123e4567-e89b-42d3-a456-426614174001";
 const deliveredA=[];
 const deliveredB=[];
 const handlerA=(event)=>{if(event.worldId===worldA) deliveredA.push(event.cursor);};
 const handlerB=(event)=>{if(event.worldId===worldB) deliveredB.push(event.cursor);};
 assert.equal(dispatchSpatialEventNotification(JSON.stringify({worldId:worldA,cursor:"41"}),handlerA),true);
 assert.equal(dispatchSpatialEventNotification(JSON.stringify({worldId:worldB,cursor:"73"}),handlerB),true);
 assert.deepEqual(deliveredA,["41"]);
 assert.deepEqual(deliveredB,["73"]);
});

test("invalid notifications never reach a world dispatcher",()=>{
 let calls=0;
 assert.equal(dispatchSpatialEventNotification(JSON.stringify({worldId:"invalid",cursor:"1"}),()=>{calls++;}),false);
 assert.equal(calls,0);
});


test("listener recovery wakes every active world after resubscription",()=>{
 const activeWorlds=["world-a","world-b","world-c"];
 const recovered=[];
 const count=wakeSpatialWorldDispatchers(activeWorlds,(worldId)=>recovered.push(worldId));
 assert.equal(count,3);
 assert.deepEqual(recovered,activeWorlds);
});

test("one world recovery failure does not block other active worlds",()=>{
 const attempted=[];
 const count=wakeSpatialWorldDispatchers(["world-a","world-b","world-c"],(worldId)=>{
  attempted.push(worldId);
  if(worldId==="world-b") throw new Error("dispatcher_unavailable");
 });
 assert.equal(count,2);
 assert.deepEqual(attempted,["world-a","world-b","world-c"]);
});

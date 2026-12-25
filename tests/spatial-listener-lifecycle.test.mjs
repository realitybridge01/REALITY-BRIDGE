import test from "node:test";
import assert from "node:assert/strict";
import {
  canScheduleSpatialListenerReconnect,
  isSpatialListenerGenerationCurrent,
} from "../dist/engines/spatial/listener-lifecycle.js";

test("current listener generation remains active until stopped",()=>{
  assert.equal(isSpatialListenerGenerationCurrent(false,7,7),true);
  assert.equal(isSpatialListenerGenerationCurrent(true,7,7),false);
});

test("stale listener generations cannot become active after replacement",()=>{
  assert.equal(isSpatialListenerGenerationCurrent(false,7,8),false);
  assert.equal(isSpatialListenerGenerationCurrent(false,8,8),true);
});

test("reconnect is scheduled only once for the current active generation",()=>{
  assert.equal(canScheduleSpatialListenerReconnect(false,8,8,false),true);
  assert.equal(canScheduleSpatialListenerReconnect(false,8,8,true),false);
  assert.equal(canScheduleSpatialListenerReconnect(true,8,8,false),false);
  assert.equal(canScheduleSpatialListenerReconnect(false,7,8,false),false);
});

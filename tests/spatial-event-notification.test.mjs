import test from "node:test";
import assert from "node:assert/strict";
import {parseSpatialEventNotification} from "../dist/engines/spatial/event-notification.js";

test("accepts a valid world and durable cursor",()=>{
 assert.deepEqual(parseSpatialEventNotification(JSON.stringify({worldId:"123e4567-e89b-42d3-a456-426614174000",cursor:"90071992547409931"})),{worldId:"123e4567-e89b-42d3-a456-426614174000",cursor:"90071992547409931"});
});
test("rejects malformed JSON and invalid identifiers",()=>{
 assert.equal(parseSpatialEventNotification("{"),null);
 assert.equal(parseSpatialEventNotification(JSON.stringify({worldId:"not-a-uuid",cursor:"1"})),null);
 assert.equal(parseSpatialEventNotification(JSON.stringify({worldId:"123e4567-e89b-42d3-a456-426614174000",cursor:"-1"})),null);
 assert.equal(parseSpatialEventNotification(JSON.stringify({worldId:"123e4567-e89b-42d3-a456-426614174000",cursor:1})),null);
});

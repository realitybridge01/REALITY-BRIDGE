import test from "node:test";
import assert from "node:assert/strict";
import {resolveSpatialEventCursor} from "../dist/engines/spatial/event-cursor.js";

test("uses high-water cursor when no Last-Event-ID is supplied",()=>{
 assert.equal(resolveSpatialEventCursor(undefined,"90071992547409930"),"90071992547409930");
});
test("accepts a valid older durable cursor without Number precision loss",()=>{
 assert.equal(resolveSpatialEventCursor("90071992547409929","90071992547409930"),"90071992547409929");
});
test("resets a future cursor to the current high-water mark",()=>{
 assert.equal(resolveSpatialEventCursor("90071992547409931","90071992547409930"),"90071992547409930");
});
test("rejects malformed cursors by falling back to high-water",()=>{
 for(const value of ["","-1","1.5","NaN","1e3","abc"])assert.equal(resolveSpatialEventCursor(value,"12"),"12");
});
test("rejects an invalid database high-water cursor",()=>{
 assert.throws(()=>resolveSpatialEventCursor("1","not-a-number"),/spatial_event_cursor_invalid/);
});

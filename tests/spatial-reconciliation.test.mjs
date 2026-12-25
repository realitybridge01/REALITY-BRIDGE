import test from "node:test";
import assert from "node:assert/strict";
import {planSpatialReconciliation} from "../dist/engines/spatial/reconciliation.js";

test("advances all streams but reconciles only identities with visible events",()=>{
 const result=planSpatialReconciliation([
  {identityId:"a",cursor:"10"},
  {identityId:"b",cursor:"10"},
  {identityId:"c",cursor:"15"}
 ],"20",new Map([["a","17"],["c","19"]]));
 assert.deepEqual(result,[
  {identityId:"a",previousCursor:"10",nextCursor:"20",reconcile:true},
  {identityId:"b",previousCursor:"10",nextCursor:"20",reconcile:false},
  {identityId:"c",previousCursor:"15",nextCursor:"20",reconcile:true}
 ]);
});
test("uses each stream cursor when two streams share one identity",()=>{
 const result=planSpatialReconciliation([
  {identityId:"a",cursor:"10"},
  {identityId:"a",cursor:"18"}
 ],"20",new Map([["a","15"]]));
 assert.equal(result[0].reconcile,true);
 assert.equal(result[1].reconcile,false);
});
test("does not reconcile an identity whose newest visible event is outside the cursor window",()=>{
 const result=planSpatialReconciliation([{identityId:"a",cursor:"10"}],"20",new Map([["a","21"]]));
 assert.equal(result[0].reconcile,false);
});
test("rejects malformed cursors",()=>{
 assert.throws(()=>planSpatialReconciliation([{identityId:"a",cursor:"x"}],"20",new Map()),/spatial_event_cursor_invalid/);
 assert.throws(()=>planSpatialReconciliation([{identityId:"a",cursor:"10"}],"x",new Map()),/spatial_event_cursor_invalid/);
});
test("preserves BIGSERIAL precision",()=>{
 const result=planSpatialReconciliation([{identityId:"a",cursor:"90071992547409929"}],"90071992547409931",new Map([["a","90071992547409930"]]));
 assert.equal(result[0].reconcile,true);
});

import test from "node:test";
import assert from "node:assert/strict";
import {validateSpatialUpdate,gpsToLocalMeters} from "../dist/engines/spatial/types.js";
test("validates remote movement and rejects non-finite coordinates",()=>{
 const valid=validateSpatialUpdate({mode:"remote",expectedSequence:0,position:{x:1,y:2,z:0},observedAt:new Date().toISOString()});
 assert.equal(valid.valid,true);
 const invalid=validateSpatialUpdate({mode:"remote",expectedSequence:0,position:{x:Infinity,y:0,z:0},observedAt:new Date().toISOString()});
 assert.equal(invalid.valid,false);
});
test("requires accurate physical GPS and valid geographic bounds",()=>{
 assert.equal(validateSpatialUpdate({mode:"physical",expectedSequence:0,gps:{latitude:27,longitude:-110,accuracyM:8},observedAt:new Date().toISOString()}).valid,true);
 assert.equal(validateSpatialUpdate({mode:"physical",expectedSequence:0,gps:{latitude:95,longitude:0,accuracyM:8},observedAt:new Date().toISOString()}).valid,false);
});
test("normalizes orientation quaternions",()=>{
 const result=validateSpatialUpdate({mode:"remote",expectedSequence:0,position:{x:0,y:0,z:0},rotation:{x:0,y:0,z:0,w:2},observedAt:new Date().toISOString()});
 assert.equal(result.valid,true);
 if(result.valid)assert.equal(result.value.rotation?.w,1);
});
test("maps GPS offsets into local east/north meters",()=>{
 const p=gpsToLocalMeters(27.5,-109.9,27.5,-109.9);
 assert.equal(p.x,0);assert.equal(p.y,0);
 const east=gpsToLocalMeters(27.5,-109.899,27.5,-109.9);
 assert.ok(east.x>90&&east.x<110);
});

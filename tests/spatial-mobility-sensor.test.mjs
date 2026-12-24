import test from "node:test";
import assert from "node:assert/strict";
import {validateMobilitySensorObservation} from "../src/engines/spatial/mobility-sensor.js";
test("accepts a valid Android observation",()=>{const r=validateMobilitySensorObservation({platform:"android",activity:"walking",confidence:85,sampledAt:new Date().toISOString()});assert.equal(r.valid,true);});
test("accepts a valid iOS observation",()=>{const r=validateMobilitySensorObservation({platform:"ios",activity:"vehicle",confidence:90,sampledAt:new Date().toISOString()});assert.equal(r.valid,true);});
test("rejects unsupported platforms",()=>{const r=validateMobilitySensorObservation({platform:"web",activity:"walking",confidence:80,sampledAt:new Date().toISOString()});assert.equal(r.valid,false);});
test("rejects confidence outside 0..100",()=>{const r=validateMobilitySensorObservation({platform:"android",activity:"walking",confidence:101,sampledAt:new Date().toISOString()});assert.equal(r.valid,false);});
test("rejects stale observations",()=>{const r=validateMobilitySensorObservation({platform:"android",activity:"walking",confidence:80,sampledAt:new Date(Date.now()-180000).toISOString()});assert.equal(r.valid,false);});
test("rejects malformed payload",()=>{assert.equal(validateMobilitySensorObservation(null).valid,false);});

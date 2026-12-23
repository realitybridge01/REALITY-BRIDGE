import test from "node:test";
import assert from "node:assert/strict";
import {validateRegisterDevice} from "../dist/engines/identity/devices.js";
test("accepts supported device metadata",()=>{assert.deepEqual(validateRegisterDevice({deviceLabel:"My phone",platform:"android"}),{valid:true,value:{deviceLabel:"My phone",platform:"android"}})});
test("rejects invalid platform and empty label",()=>{assert.equal(validateRegisterDevice({deviceLabel:" ",platform:"android"}).valid,false);assert.equal(validateRegisterDevice({deviceLabel:"Phone",platform:"smart-tv"}).valid,false)});

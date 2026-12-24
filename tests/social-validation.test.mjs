import test from "node:test";
import assert from "node:assert/strict";
import {validateSocialMessage,validateSocialGroup,validateSocialPrivacy} from "../src/engines/social/types.js";

test("accepts a trimmed social message",()=>{const r=validateSocialMessage({body:"  hello world  "});assert.equal(r.valid,true);if(r.valid)assert.equal(r.value.body,"hello world");});
test("rejects empty and oversized messages",()=>{assert.equal(validateSocialMessage({body:"  "}).valid,false);assert.equal(validateSocialMessage({body:"x".repeat(4001)}).valid,false);});
test("rejects non-object message payloads",()=>{assert.equal(validateSocialMessage(null).valid,false);});
test("accepts a valid private group",()=>{const r=validateSocialGroup({name:"Explorers",description:"A group",visibility:"private"});assert.equal(r.valid,true);});
test("rejects invalid group names and visibility",()=>{assert.equal(validateSocialGroup({name:" ",visibility:"open"}).valid,false);});
test("accepts explicit privacy policy",()=>{const r=validateSocialPrivacy({presenceVisibility:"friends",allowFriendRequests:false,allowDirectMessages:"nobody"});assert.equal(r.valid,true);});
test("rejects incomplete privacy policy",()=>{assert.equal(validateSocialPrivacy({presenceVisibility:"friends"}).valid,false);});

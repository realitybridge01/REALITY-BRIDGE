import test from "node:test";
import assert from "node:assert/strict";
import { validateCreateAvatar } from "../dist/engines/avatar/types.js";
const identityId = "7b7c6e2e-2a5d-4b7c-9a6a-6b7c6e2e2a5d";
test("accepts a private humanoid avatar with defaults", () => {
 const result=validateCreateAvatar({identityId,avatarKey:"main_avatar",displayName:"Main",avatarKind:"humanoid",rigType:"humanoid"});
 assert.equal(result.valid,true);
 if(result.valid){assert.equal(result.value.visibility,"private");assert.deepEqual(result.value.appearance,{});assert.equal(result.value.isDefault,false);}
});
test("accepts abstract artificial embodiment data", () => {
 const result=validateCreateAvatar({identityId,avatarKey:"agent_form",displayName:"Bridge Agent",avatarKind:"abstract",rigType:"none",visibility:"unlisted",appearance:{palette:"neutral"}});
 assert.equal(result.valid,true);
});
test("rejects malformed owner, key, rig, visibility and appearance", () => {
 const result=validateCreateAvatar({identityId:"bad",avatarKey:"x",displayName:" ",avatarKind:"humanoid",rigType:"unknown",visibility:"world",appearance:[]});
 assert.equal(result.valid,false);
 if(!result.valid){for(const error of ["identity_id_invalid","avatar_key_invalid","display_name_invalid","rig_type_invalid","visibility_invalid","appearance_must_be_object"]) assert.ok(result.errors.includes(error));}
});
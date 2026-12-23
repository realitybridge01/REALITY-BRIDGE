import test from "node:test";
import assert from "node:assert/strict";
import {createRecoveryCode,hashRecoveryCode,recoveryCodeHashesMatch} from "../dist/engines/identity/recovery-codes.js";
test("recovery codes are unique and strictly formatted",()=>{const a=createRecoveryCode(),b=createRecoveryCode();assert.match(a.code,/^RB-[A-Z0-9_-]{32}$/);assert.notEqual(a.code,b.code);assert.equal(a.codeHash,hashRecoveryCode(a.code));});
test("recovery code hash comparison rejects invalid and altered codes",()=>{const a=createRecoveryCode();assert.equal(recoveryCodeHashesMatch(a.code,a.codeHash),true);assert.equal(recoveryCodeHashesMatch(a.code+"X",a.codeHash),false);assert.equal(recoveryCodeHashesMatch("invalid",a.codeHash),false);assert.throws(()=>hashRecoveryCode("invalid"),/recovery_code_invalid/);});

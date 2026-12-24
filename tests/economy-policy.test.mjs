import test from "node:test";
import assert from "node:assert/strict";
import {
  assertConversionDirection,
  convertJaxRealToJaxcoin,
  evaluateMonthlyTransferLimit,
  validateTransferCommand,
} from "../dist/engines/economy/policy.js";

test("combined monthly outgoing transfer cap is exactly USD 200",()=>{
  assert.deepEqual(evaluateMonthlyTransferLimit(0,20000),{allowed:true});
  assert.deepEqual(evaluateMonthlyTransferLimit(15000,5000),{allowed:true});
  assert.deepEqual(evaluateMonthlyTransferLimit(15000,5001),{
    allowed:false,reason:"monthly_transfer_limit_exceeded",
  });
});

test("invalid or negative monthly usage is denied",()=>{
  assert.equal(evaluateMonthlyTransferLimit(-1,100).allowed,false);
  assert.equal(evaluateMonthlyTransferLimit(0,0).allowed,false);
  assert.equal(evaluateMonthlyTransferLimit(20001,1).allowed,false);
});

test("JaXReal to JaXcoin is the only permitted conversion direction",()=>{
  assert.doesNotThrow(()=>assertConversionDirection("JAXREAL","JAXCOIN"));
  assert.throws(()=>assertConversionDirection("JAXCOIN","JAXREAL"),/conversion_direction_forbidden/);
  assert.throws(()=>assertConversionDirection("JAXCOIN","JAXCOIN"),/conversion_direction_forbidden/);
});

test("conversion uses integer arithmetic and rejects invalid values",()=>{
  assert.equal(convertJaxRealToJaxcoin(101n,2n,1n),202n);
  assert.equal(convertJaxRealToJaxcoin(1n,1n,2n),0n);
  assert.throws(()=>convertJaxRealToJaxcoin(0n,2n,1n),/conversion_amount_invalid/);
});

test("transfer command rejects self transfers and untrusted invalid values",()=>{
  const valid={
    senderIdentityId:"11111111-1111-4111-8111-111111111111",
    recipientIdentityId:"22222222-2222-4222-8222-222222222222",
    currency:"JAXCOIN",amountUnits:"100",usdValueCents:500,
    purpose:"romantic",idempotencyKey:"transfer-0001",
  };
  assert.equal(validateTransferCommand(valid),true);
  assert.equal(validateTransferCommand({...valid,recipientIdentityId:valid.senderIdentityId}),false);
  assert.equal(validateTransferCommand({...valid,usdValueCents:20001}),false);
  assert.equal(validateTransferCommand({...valid,currency:"USD"}),false);
});

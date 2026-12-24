import { TRANSFER_PURPOSES, WALLET_CURRENCIES, type TransferCommand, type WalletCurrency } from "./types.js";
export const MONTHLY_TRANSFER_LIMIT_USD_CENTS = 20_000;
export const JAXCOIN_PER_USD = 2;
export type PolicyResult = { allowed: true } | { allowed: false; reason: string };
export function validateWalletCurrency(value: unknown): value is WalletCurrency {
  return typeof value === "string" && (WALLET_CURRENCIES as readonly string[]).includes(value);
}
export function validateTransferCommand(value: unknown): value is TransferCommand {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const input = value as Record<string, unknown>;
  return typeof input.senderIdentityId === "string" && /^[0-9a-f-]{36}$/i.test(input.senderIdentityId) &&
    typeof input.recipientIdentityId === "string" && /^[0-9a-f-]{36}$/i.test(input.recipientIdentityId) &&
    input.senderIdentityId !== input.recipientIdentityId && validateWalletCurrency(input.currency) &&
    typeof input.amountUnits === "string" && /^[1-9][0-9]{0,17}$/.test(input.amountUnits) &&
    Number.isSafeInteger(input.usdValueCents) && (input.usdValueCents as number)>0 &&
    (input.usdValueCents as number)<=MONTHLY_TRANSFER_LIMIT_USD_CENTS &&
    typeof input.purpose === "string" && (TRANSFER_PURPOSES as readonly string[]).includes(input.purpose) &&
    typeof input.idempotencyKey === "string" && /^[a-zA-Z0-9._:-]{8,160}$/.test(input.idempotencyKey);
}
export function evaluateMonthlyTransferLimit(currentUsdCents:number, requestedUsdCents:number):PolicyResult {
  if(!Number.isSafeInteger(currentUsdCents)||currentUsdCents<0||currentUsdCents>MONTHLY_TRANSFER_LIMIT_USD_CENTS)
    return {allowed:false,reason:"monthly_usage_invalid"};
  if(!Number.isSafeInteger(requestedUsdCents)||requestedUsdCents<=0)
    return {allowed:false,reason:"transfer_value_invalid"};
  if(currentUsdCents+requestedUsdCents>MONTHLY_TRANSFER_LIMIT_USD_CENTS)
    return {allowed:false,reason:"monthly_transfer_limit_exceeded"};
  return {allowed:true};
}
export function assertConversionDirection(from:WalletCurrency,to:WalletCurrency):void {
  if(from!=="JAXREAL"||to!=="JAXCOIN") throw new Error("conversion_direction_forbidden");
}
export function convertJaxRealToJaxcoin(amountMinorUnits:bigint,numerator:bigint,denominator:bigint):bigint {
  if(amountMinorUnits<=0n||numerator<=0n||denominator<=0n) throw new Error("conversion_amount_invalid");
  return amountMinorUnits*numerator/denominator;
}
export function validateMonthlyTransferCap(currentUsdCents:number,requestedUsdCents:number):void {
  const result=evaluateMonthlyTransferLimit(currentUsdCents,requestedUsdCents);
  if(!result.allowed) throw new Error(result.reason);
}
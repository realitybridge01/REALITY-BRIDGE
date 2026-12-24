import type { QueryResultRow } from "pg";
import { createHash } from "node:crypto";
import { getDatabasePool } from "../../system/database.js";
import { appendAuditEventInTransaction } from "../audit/repository.js";
import type { WalletCurrency } from "./types.js";

export interface WalletProduct {
  sku:string; currency:WalletCurrency; priceUsdCents:string; creditUnits:string;
}
export interface WalletPurchaseOrder {
  id:string; identityId:string; sku:string; currency:WalletCurrency;
  priceUsdCents:string; creditUnits:string; provider:string; status:string;
  expiresAt:string; createdAt:string;
}
interface ProductRow extends QueryResultRow {
 sku:string;wallet_currency:WalletCurrency;price_usd_cents:string;credit_units:string;
}
interface OrderRow extends QueryResultRow {
 id:string;identity_id:string;sku:string;wallet_currency:WalletCurrency;
 price_usd_cents:string;credit_units:string;provider:string;order_status:string;
 expires_at:Date;created_at:Date;
}
function mapOrder(row:OrderRow):WalletPurchaseOrder {
 return {id:row.id,identityId:row.identity_id,sku:row.sku,currency:row.wallet_currency,
  priceUsdCents:row.price_usd_cents,creditUnits:row.credit_units,provider:row.provider,
  status:row.order_status,expiresAt:row.expires_at.toISOString(),createdAt:row.created_at.toISOString()};
}
export async function listActiveWalletProducts():Promise<WalletProduct[]> {
 const result=await getDatabasePool().query<ProductRow>(
  `SELECT sku,wallet_currency,price_usd_cents::text,credit_units::text
   FROM rb_wallet_products WHERE active=true ORDER BY wallet_currency,price_usd_cents`);
 return result.rows.map(row=>({sku:row.sku,currency:row.wallet_currency,
  priceUsdCents:row.price_usd_cents,creditUnits:row.credit_units}));
}

/** Creates a pending order from a server-managed SKU. It never credits a wallet. */
export async function createWalletPurchaseOrder(input:{
 identityId:string;sku:string;provider:string;expiresInMinutes?:number;
}):Promise<WalletPurchaseOrder> {
 if(!/^[0-9a-f-]{36}$/i.test(input.identityId)||!/^[a-z0-9][a-z0-9_-]{2,63}$/.test(input.sku)||
    !/^[a-zA-Z0-9_-]{2,40}$/.test(input.provider)) throw new Error("purchase_order_input_invalid");
 const minutes=input.expiresInMinutes??30;
 if(!Number.isInteger(minutes)||minutes<5||minutes>120) throw new Error("purchase_expiry_invalid");
 const db=getDatabasePool();const client=await db.connect();
 try {
  await client.query("BEGIN");
  const identity=await client.query<{id:string;status:string}>(
   "SELECT id,status FROM rb_identities WHERE id=$1 FOR UPDATE",[input.identityId]);
  if(identity.rows[0]?.status!=="active") throw new Error("purchase_identity_unavailable");
  const product=await client.query<ProductRow>(
   "SELECT sku,wallet_currency,price_usd_cents::text,credit_units::text FROM rb_wallet_products WHERE sku=$1 AND active=true FOR SHARE",
   [input.sku]);
  const selected=product.rows[0];if(!selected) throw new Error("wallet_product_unavailable");
  const result=await client.query<OrderRow>(
   `INSERT INTO rb_wallet_purchase_orders(identity_id,sku,wallet_currency,price_usd_cents,
    credit_units,provider,expires_at)
    VALUES($1,$2,$3,$4::bigint,$5::bigint,$6,now()+($7::text||' minutes')::interval)
    RETURNING id,identity_id,sku,wallet_currency,price_usd_cents::text,credit_units::text,
     provider,order_status,expires_at,created_at`,
   [input.identityId,input.sku,selected.wallet_currency,selected.price_usd_cents,
    selected.credit_units,input.provider,String(minutes)]);
  const order=result.rows[0];if(!order) throw new Error("purchase_order_create_failed");
  await appendAuditEventInTransaction(client,{actorIdentityId:input.identityId,
   subjectIdentityId:input.identityId,eventType:"economy.purchase.order.created",
   outcome:"success",source:"economy-engine",
   metadata:{orderId:order.id,sku:order.sku,currency:order.wallet_currency,
    priceUsdCents:order.price_usd_cents}});
  await client.query("COMMIT");return mapOrder(order);
 } catch(error) {try{await client.query("ROLLBACK");}catch{/* preserve error */}throw error;}
 finally {client.release();}
}

/**
 * Call only after the provider adapter has verified its signature and fetched/validated
 * the payment directly with the provider. Provider amount must be the captured amount.
 */
export async function creditWalletPurchaseFromVerifiedProviderEvent(input:{
 provider:string;providerEventId:string;eventType:string;payload:string;
 providerPaymentId:string;orderId:string;capturedUsdCents:number;
}):Promise<{orderId:string;creditedUnits:string;currency:WalletCurrency;alreadyProcessed:boolean}> {
 if(!/^[a-zA-Z0-9_-]{2,40}$/.test(input.provider)||
    !/^[a-zA-Z0-9_.:-]{4,200}$/.test(input.providerEventId)||
    !/^[a-zA-Z0-9_.:-]{4,200}$/.test(input.providerPaymentId)||
    !/^[0-9a-f-]{36}$/i.test(input.orderId)||
    !Number.isSafeInteger(input.capturedUsdCents)||input.capturedUsdCents<=0||
    typeof input.payload!=="string"||input.payload.length>256_000)
  throw new Error("provider_event_invalid");
 const digest=createHash("sha256").update(input.payload).digest("hex");
 const db=getDatabasePool();const client=await db.connect();
 try {
  await client.query("BEGIN");
  const orderResult=await client.query<OrderRow>(
   `SELECT id,identity_id,sku,wallet_currency,price_usd_cents::text,credit_units::text,
    provider,order_status,expires_at,created_at
    FROM rb_wallet_purchase_orders WHERE id=$1 FOR UPDATE`,[input.orderId]);
  const order=orderResult.rows[0];if(!order) throw new Error("purchase_order_not_found");
  if(order.provider!==input.provider) throw new Error("provider_mismatch");
  if(order.order_status==="credited") {
   await client.query("ROLLBACK");
   return {orderId:order.id,creditedUnits:order.credit_units,currency:order.wallet_currency,alreadyProcessed:true};
  }
  if(order.order_status!=="pending") throw new Error("purchase_order_not_pending");
  if(order.expires_at.getTime()<Date.now()) throw new Error("purchase_order_expired");
  if(Number(order.price_usd_cents)!==input.capturedUsdCents) throw new Error("provider_amount_mismatch");
  const event=await client.query(
   `INSERT INTO rb_wallet_provider_events(provider,provider_event_id,event_type,payload_digest,purchase_order_id)
    VALUES($1,$2,$3,$4,$5) ON CONFLICT(provider,provider_event_id) DO NOTHING RETURNING provider_event_id`,
   [input.provider,input.providerEventId,input.eventType,digest,order.id]);
  if(event.rowCount!==1) throw new Error("provider_event_already_processed");
  await client.query(
   "UPDATE rb_wallet_purchase_orders SET order_status='paid',provider_payment_id=$2,paid_at=now() WHERE id=$1",
   [order.id,input.providerPaymentId]);
  await client.query(
   "INSERT INTO rb_wallets(identity_id,wallet_currency) VALUES($1,$2) ON CONFLICT(identity_id,wallet_currency) DO NOTHING",
   [order.identity_id,order.wallet_currency]);
  const wallet=await client.query<{id:string;wallet_status:string}>(
   "SELECT id,wallet_status FROM rb_wallets WHERE identity_id=$1 AND wallet_currency=$2 FOR UPDATE",
   [order.identity_id,order.wallet_currency]);
  if(!wallet.rows[0]||wallet.rows[0].wallet_status!=="active") throw new Error("purchase_wallet_unavailable");
  const tx=await client.query<{id:string}>(
   `INSERT INTO rb_wallet_transactions(transaction_kind,idempotency_key,external_reference,status,
    metadata,purchase_order_id)
    VALUES('purchase_credit',$1,$2,'posted',$3::jsonb,$4) RETURNING id`,
   [`purchase:${order.id}`,input.providerPaymentId,
    JSON.stringify({provider:input.provider,providerEventId:input.providerEventId,sku:order.sku}),order.id]);
  const transactionId=tx.rows[0]?.id;if(!transactionId) throw new Error("purchase_transaction_failed");
  await client.query(
   "UPDATE rb_wallets SET balance_units=balance_units+$2::bigint,updated_at=now() WHERE id=$1",
   [wallet.rows[0].id,order.credit_units]);
  await client.query(
   "INSERT INTO rb_wallet_ledger_entries(transaction_id,wallet_id,delta_units) VALUES($1,$2,$3::bigint)",
   [transactionId,wallet.rows[0].id,order.credit_units]);
  await client.query(
   "UPDATE rb_wallet_purchase_orders SET order_status='credited',credited_at=now() WHERE id=$1",[order.id]);
  await appendAuditEventInTransaction(client,{subjectIdentityId:order.identity_id,
   eventType:"economy.purchase.credited",outcome:"success",source:"economy-payment-provider",
   metadata:{orderId:order.id,transactionId,provider:input.provider,
    providerEventId:input.providerEventId,currency:order.wallet_currency,creditUnits:order.credit_units}});
  await client.query("COMMIT");
  return {orderId:order.id,creditedUnits:order.credit_units,currency:order.wallet_currency,alreadyProcessed:false};
 } catch(error) {try{await client.query("ROLLBACK");}catch{/* preserve error */}throw error;}
 finally {client.release();}
}

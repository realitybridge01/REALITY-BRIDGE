import type { QueryResultRow } from "pg";
import { getDatabasePool } from "../../system/database.js";
import { appendAuditEventInTransaction } from "../audit/repository.js";
import { MONTHLY_TRANSFER_LIMIT_USD_CENTS, validateTransferCommand } from "./policy.js";
import type { TransferCommand, TransferReceipt, WalletCurrency, WalletSnapshot } from "./types.js";

interface WalletRow extends QueryResultRow {
  id:string; identity_id:string; wallet_currency:WalletCurrency; balance_units:string;
  wallet_status:"active"|"frozen"|"closed";
}
function mapWallet(row:WalletRow):WalletSnapshot {
  return {walletId:row.id,identityId:row.identity_id,currency:row.wallet_currency,
    balanceUnits:row.balance_units,status:row.wallet_status};
}

export async function getIdentityWallets(identityId:string):Promise<WalletSnapshot[]> {
  if(!/^[0-9a-f-]{36}$/i.test(identityId)) throw new Error("identity_id_invalid");
  const result=await getDatabasePool().query<WalletRow>(
    `SELECT id,identity_id,wallet_currency,balance_units::text,wallet_status
     FROM rb_wallets WHERE identity_id=$1 ORDER BY wallet_currency`,[identityId]);
  return result.rows.map(mapWallet);
}

/**
 * Transfers value between two existing identities. usdValueCents must be computed
 * by a trusted server-side valuation service, never copied from an HTTP request.
 */
export async function transferWalletValue(command:TransferCommand):Promise<TransferReceipt> {
  if(!validateTransferCommand(command)) throw new Error("transfer_command_invalid");
  const amount=BigInt(command.amountUnits);
  if(amount<=0n) throw new Error("transfer_amount_invalid");
  const db=getDatabasePool();
  const client=await db.connect();
  try {
    await client.query("BEGIN");
    const prior=await client.query<{id:string}>(
      "SELECT id FROM rb_wallet_transactions WHERE idempotency_key=$1",[command.idempotencyKey]);
    if(prior.rows[0]) throw new Error("transfer_idempotency_conflict");

    const identities=await client.query<{id:string;status:string}>(
      "SELECT id,status FROM rb_identities WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE",
      [[command.senderIdentityId,command.recipientIdentityId]]);
    if(identities.rows.length!==2||identities.rows.some(row=>row.status!=="active"))
      throw new Error("transfer_identity_unavailable");

    await client.query(
      `INSERT INTO rb_wallets(identity_id,wallet_currency)
       VALUES($1,$3),($2,$3) ON CONFLICT(identity_id,wallet_currency) DO NOTHING`,
      [command.senderIdentityId,command.recipientIdentityId,command.currency]);
    const wallets=await client.query<WalletRow>(
      `SELECT id,identity_id,wallet_currency,balance_units::text,wallet_status
       FROM rb_wallets WHERE identity_id=ANY($1::uuid[]) AND wallet_currency=$2
       ORDER BY id FOR UPDATE`,
      [[command.senderIdentityId,command.recipientIdentityId],command.currency]);
    const sender=wallets.rows.find(row=>row.identity_id===command.senderIdentityId);
    const recipient=wallets.rows.find(row=>row.identity_id===command.recipientIdentityId);
    if(!sender||!recipient) throw new Error("transfer_wallet_unavailable");
    if(sender.wallet_status!=="active"||recipient.wallet_status!=="active")
      throw new Error("transfer_wallet_not_active");
    if(BigInt(sender.balance_units)<amount) throw new Error("wallet_insufficient_funds");

    const now=new Date();
    const monthStart=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1)).toISOString().slice(0,10);
    const usage=await client.query<{usd_value_cents:string}>(
      `INSERT INTO rb_wallet_monthly_transfer_usage(identity_id,month_start,usd_value_cents)
       VALUES($1,$2,$3)
       ON CONFLICT(identity_id,month_start) DO UPDATE
       SET usd_value_cents=rb_wallet_monthly_transfer_usage.usd_value_cents+EXCLUDED.usd_value_cents,
           updated_at=now()
       WHERE rb_wallet_monthly_transfer_usage.usd_value_cents+EXCLUDED.usd_value_cents <= $4
       RETURNING usd_value_cents::text`,
      [command.senderIdentityId,monthStart,command.usdValueCents,MONTHLY_TRANSFER_LIMIT_USD_CENTS]);
    if(!usage.rows[0]) throw new Error("monthly_transfer_limit_exceeded");

    const transaction=await client.query<{id:string;created_at:Date}>(
      `INSERT INTO rb_wallet_transactions(transaction_kind,idempotency_key,status,metadata)
       VALUES('transfer',$1,'posted',$2::jsonb) RETURNING id,created_at`,
      [command.idempotencyKey,JSON.stringify({purpose:command.purpose,currency:command.currency})]);
    const transactionId=transaction.rows[0]?.id;
    if(!transactionId) throw new Error("transfer_transaction_create_failed");

    const debit=await client.query(
      `UPDATE rb_wallets SET balance_units=balance_units-$2::bigint,updated_at=now()
       WHERE id=$1 AND balance_units >= $2::bigint AND wallet_status='active'`,
      [sender.id,amount.toString()]);
    if(debit.rowCount!==1) throw new Error("wallet_insufficient_funds");
    await client.query(
      "UPDATE rb_wallets SET balance_units=balance_units+$2::bigint,updated_at=now() WHERE id=$1 AND wallet_status='active'",
      [recipient.id,amount.toString()]);
    await client.query(
      "INSERT INTO rb_wallet_ledger_entries(transaction_id,wallet_id,delta_units) VALUES($1,$2,$3::bigint),($1,$4,$5::bigint)",
      [transactionId,sender.id,(-amount).toString(),recipient.id,amount.toString()]);
    await client.query(
      `INSERT INTO rb_wallet_transfers(transaction_id,sender_identity_id,recipient_identity_id,
       wallet_currency,amount_units,usd_value_cents,transfer_purpose)
       VALUES($1,$2,$3,$4,$5::bigint,$6,$7)`,
      [transactionId,command.senderIdentityId,command.recipientIdentityId,command.currency,
       amount.toString(),command.usdValueCents,command.purpose]);
    await appendAuditEventInTransaction(client,{
      actorIdentityId:command.senderIdentityId,subjectIdentityId:command.recipientIdentityId,
      eventType:"economy.wallet.transfer",outcome:"success",source:"economy-engine",
      metadata:{transactionId,currency:command.currency,amountUnits:amount.toString(),
        usdValueCents:command.usdValueCents,purpose:command.purpose},
    });
    await client.query("COMMIT");
    return {transactionId,senderIdentityId:command.senderIdentityId,
      recipientIdentityId:command.recipientIdentityId,currency:command.currency,
      amountUnits:amount.toString(),usdValueCents:command.usdValueCents,
      monthlyLimitUsdCents:MONTHLY_TRANSFER_LIMIT_USD_CENTS,
      createdAt:(transaction.rows[0]!.created_at).toISOString()};
  } catch(error) {
    try { await client.query("ROLLBACK"); } catch { /* preserve original failure */ }
    throw error;
  } finally {
    client.release();
  }
}

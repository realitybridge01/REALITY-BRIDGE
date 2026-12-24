export const WALLET_CURRENCIES = ["JAXCOIN", "JAXREAL"] as const;
export type WalletCurrency = (typeof WALLET_CURRENCIES)[number];
export const TRANSFER_PURPOSES = ["personal", "romantic", "commercial", "other"] as const;
export type TransferPurpose = (typeof TRANSFER_PURPOSES)[number];
export interface TransferCommand {
  senderIdentityId: string;
  recipientIdentityId: string;
  currency: WalletCurrency;
  amountUnits: string;
  /** Server-calculated USD cents from an approved valuation source; never trust client input. */
  usdValueCents: number;
  purpose: TransferPurpose;
  idempotencyKey: string;
}
export interface WalletSnapshot {
  walletId: string;
  identityId: string;
  currency: WalletCurrency;
  balanceUnits: string;
  status: "active" | "frozen" | "closed";
}
export interface TransferReceipt {
  transactionId: string;
  senderIdentityId: string;
  recipientIdentityId: string;
  currency: WalletCurrency;
  amountUnits: string;
  usdValueCents: number;
  monthlyLimitUsdCents: 20000;
  createdAt: string;
}
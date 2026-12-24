BEGIN;
CREATE TABLE IF NOT EXISTS rb_wallets (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
 wallet_currency TEXT NOT NULL CHECK(wallet_currency IN ('JAXCOIN','JAXREAL')),
 balance_units BIGINT NOT NULL DEFAULT 0 CHECK(balance_units>=0),
 wallet_status TEXT NOT NULL DEFAULT 'active' CHECK(wallet_status IN ('active','frozen','closed')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(identity_id,wallet_currency),
 UNIQUE(id,identity_id,wallet_currency)
);
CREATE TABLE IF NOT EXISTS rb_wallet_transactions (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 transaction_kind TEXT NOT NULL CHECK(transaction_kind IN ('purchase_credit','earned_credit','purchase_debit','transfer','refund_credit','conversion','merchant_settlement','reversal','administrative_adjustment')),
 idempotency_key TEXT NOT NULL UNIQUE CHECK(char_length(idempotency_key) BETWEEN 8 AND 160),
 external_reference TEXT,
 status TEXT NOT NULL DEFAULT 'posted' CHECK(status IN ('pending','posted','reversed','failed')),
 metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(metadata)='object'),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rb_wallet_ledger_entries (
 id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 transaction_id UUID NOT NULL REFERENCES rb_wallet_transactions(id) ON DELETE RESTRICT,
 wallet_id UUID NOT NULL REFERENCES rb_wallets(id) ON DELETE RESTRICT,
 delta_units BIGINT NOT NULL CHECK(delta_units<>0),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rb_wallet_ledger_wallet_idx ON rb_wallet_ledger_entries(wallet_id,id DESC);
CREATE INDEX IF NOT EXISTS rb_wallet_ledger_transaction_idx ON rb_wallet_ledger_entries(transaction_id);
CREATE TABLE IF NOT EXISTS rb_wallet_transfers (
 transaction_id UUID PRIMARY KEY REFERENCES rb_wallet_transactions(id) ON DELETE RESTRICT,
 sender_identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
 recipient_identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
 wallet_currency TEXT NOT NULL CHECK(wallet_currency IN ('JAXCOIN','JAXREAL')),
 amount_units BIGINT NOT NULL CHECK(amount_units>0),
 usd_value_cents BIGINT NOT NULL CHECK(usd_value_cents>0),
 transfer_purpose TEXT NOT NULL CHECK(transfer_purpose IN ('personal','romantic','commercial','other')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK(sender_identity_id<>recipient_identity_id)
);
CREATE INDEX IF NOT EXISTS rb_wallet_transfers_sender_month_idx ON rb_wallet_transfers(sender_identity_id,created_at);
CREATE TABLE IF NOT EXISTS rb_wallet_monthly_transfer_usage (
 identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
 month_start DATE NOT NULL,
 usd_value_cents BIGINT NOT NULL DEFAULT 0 CHECK(usd_value_cents BETWEEN 0 AND 20000),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(identity_id,month_start),
 CHECK(EXTRACT(DAY FROM month_start)=1)
);
CREATE TABLE IF NOT EXISTS rb_wallet_conversion_rules (
 from_currency TEXT NOT NULL CHECK(from_currency IN ('JAXCOIN','JAXREAL')),
 to_currency TEXT NOT NULL CHECK(to_currency IN ('JAXCOIN','JAXREAL')),
 enabled BOOLEAN NOT NULL DEFAULT false,
 numerator BIGINT NOT NULL CHECK(numerator>0),
 denominator BIGINT NOT NULL CHECK(denominator>0),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(from_currency,to_currency),
 CHECK(from_currency='JAXREAL' AND to_currency='JAXCOIN')
);
INSERT INTO rb_wallet_conversion_rules(from_currency,to_currency,enabled,numerator,denominator)
VALUES('JAXREAL','JAXCOIN',false,2,1) ON CONFLICT(from_currency,to_currency) DO NOTHING;
CREATE OR REPLACE FUNCTION rb_reject_wallet_ledger_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'wallet ledger entries are append-only'; END;
$$;
DROP TRIGGER IF EXISTS rb_wallet_ledger_no_mutation ON rb_wallet_ledger_entries;
CREATE TRIGGER rb_wallet_ledger_no_mutation BEFORE UPDATE OR DELETE ON rb_wallet_ledger_entries
FOR EACH ROW EXECUTE FUNCTION rb_reject_wallet_ledger_mutation();
DROP TRIGGER IF EXISTS rb_wallet_ledger_no_truncate ON rb_wallet_ledger_entries;
CREATE TRIGGER rb_wallet_ledger_no_truncate BEFORE TRUNCATE ON rb_wallet_ledger_entries
FOR EACH STATEMENT EXECUTE FUNCTION rb_reject_wallet_ledger_mutation();
COMMENT ON TABLE rb_wallets IS 'Separate JAXCOIN simulation wallet and JAXREAL physical-commerce wallet. Balances use integer minor units.';
COMMENT ON TABLE rb_wallet_ledger_entries IS 'Append-only wallet ledger. Every balance mutation must be represented by entries in a single database transaction.';
COMMENT ON TABLE rb_wallet_monthly_transfer_usage IS 'Combined outgoing peer-transfer cap across both wallet currencies: USD 200 per sender per calendar month, stored as USD cents.';
COMMENT ON TABLE rb_wallet_conversion_rules IS 'Only JAXREAL to JAXCOIN conversion is representable; reverse conversion is structurally forbidden and conversion starts disabled.';
COMMIT;
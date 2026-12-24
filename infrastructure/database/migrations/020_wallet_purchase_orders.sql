BEGIN;
CREATE TABLE IF NOT EXISTS rb_wallet_products (
 sku TEXT PRIMARY KEY CHECK(sku ~ '^[a-z0-9][a-z0-9_-]{2,63}$'),
 wallet_currency TEXT NOT NULL CHECK(wallet_currency IN ('JAXCOIN','JAXREAL')),
 price_usd_cents BIGINT NOT NULL CHECK(price_usd_cents>0),
 credit_units BIGINT NOT NULL CHECK(credit_units>0),
 active BOOLEAN NOT NULL DEFAULT true,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rb_wallet_purchase_orders (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 identity_id UUID NOT NULL REFERENCES rb_identities(id) ON DELETE RESTRICT,
 sku TEXT NOT NULL REFERENCES rb_wallet_products(sku) ON DELETE RESTRICT,
 wallet_currency TEXT NOT NULL CHECK(wallet_currency IN ('JAXCOIN','JAXREAL')),
 price_usd_cents BIGINT NOT NULL CHECK(price_usd_cents>0),
 credit_units BIGINT NOT NULL CHECK(credit_units>0),
 provider TEXT NOT NULL CHECK(char_length(provider) BETWEEN 2 AND 40),
 provider_checkout_id TEXT,
 provider_payment_id TEXT,
 order_status TEXT NOT NULL DEFAULT 'pending' CHECK(order_status IN ('pending','paid','credited','failed','cancelled','refunded')),
 expires_at TIMESTAMPTZ NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 paid_at TIMESTAMPTZ,
 credited_at TIMESTAMPTZ,
 UNIQUE(provider,provider_checkout_id),
 UNIQUE(provider,provider_payment_id)
);
CREATE INDEX IF NOT EXISTS rb_wallet_purchase_identity_idx
 ON rb_wallet_purchase_orders(identity_id,created_at DESC);
CREATE TABLE IF NOT EXISTS rb_wallet_provider_events (
 provider TEXT NOT NULL,
 provider_event_id TEXT NOT NULL,
 event_type TEXT NOT NULL,
 payload_digest TEXT NOT NULL CHECK(payload_digest ~ '^[a-f0-9]{64}$'),
 received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 purchase_order_id UUID REFERENCES rb_wallet_purchase_orders(id) ON DELETE RESTRICT,
 PRIMARY KEY(provider,provider_event_id)
);
ALTER TABLE rb_wallet_transactions
 ADD COLUMN IF NOT EXISTS purchase_order_id UUID REFERENCES rb_wallet_purchase_orders(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX IF NOT EXISTS rb_wallet_transaction_purchase_order_idx
 ON rb_wallet_transactions(purchase_order_id) WHERE purchase_order_id IS NOT NULL;
COMMENT ON TABLE rb_wallet_products IS 'Server-controlled purchase catalog. Client submits SKU only; price and wallet credit are read from this table.';
COMMENT ON TABLE rb_wallet_purchase_orders IS 'Pending provider-backed wallet purchases. No balance is credited until a verified provider payment event is processed.';
COMMENT ON TABLE rb_wallet_provider_events IS 'Idempotency ledger for verified payment-provider webhook events.';
COMMIT;
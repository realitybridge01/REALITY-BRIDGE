BEGIN;
INSERT INTO rb_wallet_products(sku,wallet_currency,price_usd_cents,credit_units,active)
VALUES
 ('jaxcoin-5', 'JAXCOIN', 500, 10, true),
 ('jaxcoin-10','JAXCOIN',1000,20,true),
 ('jaxcoin-25','JAXCOIN',2500,50,true),
 ('jaxcoin-50','JAXCOIN',5000,100,true),
 ('jaxcoin-100','JAXCOIN',10000,200,true),
 ('jaxcoin-200','JAXCOIN',20000,400,true)
ON CONFLICT(sku) DO NOTHING;
COMMENT ON TABLE rb_wallet_products IS 'Server-managed SKU catalog. Initial JaXcoin packages follow USD 1 = 2 JaX. JaXReal packages are intentionally not seeded until its unit denomination and USD price are approved.';
COMMIT;
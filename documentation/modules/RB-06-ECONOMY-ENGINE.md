# RB-06 — Economy Engine

## Purpose
RB-06 owns the economic rules of REALITY BRIDGE. The foundation separates the simulation economy from physical-commerce purchasing through two independent wallets and an append-only ledger.

## JaXcoin (JAXCOIN)
- Simulation currency earned through approved virtual work, activities and rewards.
- Used for virtual goods, avatar needs, property and services.
- May also be purchased with real money through a verified payment-provider event.
- Does not expire solely through passage of time.
- Cannot be redeemed, withdrawn or converted into JaXReal.
- Reference issuance rule: USD 1.00 = 2 JaXcoin. This is not a client-controlled exchange quote.

## JaXReal (JAXREAL)
- Separate wallet for physical commerce, real-world reservations and delivery orders.
- May be purchased with real money through a verified payment-provider event.
- May be transferred between identities subject to the combined monthly outgoing limit.
- May be converted only into JaXcoin when enabled and legally approved.
- The exact JaXReal denomination and USD conversion rate are intentionally not fixed yet. The system must not infer parity with USD.

## Peer transfer policy
- Personal, romantic, commercial and other transfer purposes are supported.
- USD 200.00 maximum outgoing total per sending identity per calendar month, combined across both wallets.
- The limit is not multiplied by recipients, devices or wallet count.
- The server must calculate USD valuation from an approved authoritative source. A client must never submit or choose the USD valuation.
- Failed or denied transfers do not consume the limit.
- Idempotency keys prevent duplicate processing.
- Monthly usage and both wallet movements must be committed atomically; the conditional usage update must enforce current plus requested value less than or equal to 20,000 USD cents.
- Reversals and refunds must reference the original transaction and must not become a method to evade the limit.
- Identity status, wallet status, recipient eligibility, fraud controls and regulatory checks are required before posting.

## Ledger invariants
- At most one wallet per identity and currency.
- Balances are non-negative integer minor units; floating-point arithmetic is prohibited.
- Every balance change must have an append-only ledger entry and transaction record.
- Balance updates and ledger entries commit or roll back together.
- Conversion direction is structurally restricted to JAXREAL -> JAXCOIN. No reverse conversion rule exists.
- Purchase credits require verified server-side provider events, signature validation, event idempotency and reconciliation. Public API requests must never mint balances.
- Refunds should first offer JaXcoin when legally permissible and accepted. If declined or monetary refund is legally required, the original payment route must be supported.

## Database foundation
Migration 019 creates rb_wallets, rb_wallet_transactions, rb_wallet_ledger_entries, rb_wallet_transfers, rb_wallet_monthly_transfer_usage and rb_wallet_conversion_rules.
Conversion is disabled by default pending regulatory and commercial approval. The database only permits the JaXReal-to-JaXcoin direction.

## Integration status
This phase adds the database schema, pure domain policy, wallet read repository and transactional peer-transfer repository. The transfer repository locks both identities and wallets, atomically reserves combined monthly USD usage, writes paired ledger entries, and appends an audit event. It is not yet exposed through HTTP. The API does not create purchased balances, connect a payment provider, calculate JaXReal USD valuation, or execute settlement/refund workflows. Those require verified provider webhooks and an approved authoritative valuation source before wallets can hold purchased value.

## Regulatory boundary
The legal classification of purchase, custody, transfer, conversion, refund and merchant-settlement flows must be reviewed for each launch jurisdiction with qualified counsel and the selected regulated payment provider. Product limits do not replace statutory controls.

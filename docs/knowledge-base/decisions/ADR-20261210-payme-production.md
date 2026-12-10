# ADR-20261210: Atomic Payme purchases in the platform database

- **Status:** Accepted
- **Decision date:** 2026-12-10
- **Author:** Sardor
- **Related changes:** payment provider feature branch, same commit as this record
- **Modules:** `payment/billing.py`, `payment/payme/*.py`, `api/apps/payme_app.py`, checkout, payment modal and payment deployment configuration

## 1. Context

The owner reported acceptance of the isolated Node sandbox and authorized production. The official production window subsequently returned an unavailable supplier, so the production API is prepared with customer checkout gated pending Payme confirmation. The standalone demo has its own SQLite orders and cannot atomically grant real Swipies purchases in MySQL. The existing Click implementation already provides platform-owned authoritative orders and transactional fulfillment.

## 2. Alternatives

1. A Node-to-platform fulfillment bridge would preserve one transport but require distributed delivery/reconciliation and careful paid-without-grant recovery across two databases.
2. Replacing the approved sandbox would reduce services but disrupt validation data and the test credential contract.
3. A platform Python Merchant API with shared purchase grants provides one database transaction for payment and fulfillment, while private auth routing preserves the existing sandbox. This option is selected.

## 3. Decision

Keep Node test data and service unchanged. Route its test Authorization to Node and other traffic to production Python, with independent credential verification at both destinations. Store only a generated root-only runtime map; never version credential-derived output. Expose six Merchant API methods with exact tiyin/account validation and a new additive `payme_payment_transactions` table. Use order-before-transaction locks, provider ID uniqueness, idempotent transitions and 12-hour expiry.

Extract Click's authoritative purchase creation and atomic grants into shared billing, keeping its external Shop API unchanged. PerformTransaction commits payment, ledger and subscription/license/advertiser delivery together. Fully delivered digital purchases reject cancellation with the official -31007 condition; no false refund is recorded. Return URLs only trigger authenticated status reads. Production and sandbox secrets remain in separate private files outside Git, and the browser receives only public checkout parameters.

## 4. Consequences and verification

Payment/grant consistency and retry safety are maintained in one database. The tradeoffs are two Merchant implementations, a private auth router and an explicit separate refund procedure for delivered services. The deployment must initialize an additive table, install private configuration and allow backend startup before enabling frontend traffic. Existing approved sandbox transactions are preserved.

Validation: 35 Payme tests, 27 Click tests, 30 standalone Node tests, seven actual-model checks in a dropped disposable MySQL schema, production frontend build/lint, isolated browser checks and six authenticated read-only/unknown-object production probes. Actual card payment remains untested and customer checkout is gated by the provider's unavailable-supplier response. See [production operations and verification](../payme-production.md) for commands, endpoints, security constraints and scope.

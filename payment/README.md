# Payment providers

> Current production state (2026-12-10): Click is enabled; Payme production API is deployed but customer checkout is gated because its official page reports an unavailable supplier. Payme callbacks use atomic platform fulfillment and a private production key; Node remains the approved sandbox. See [production configuration and verification](../docs/knowledge-base/payme-production.md). Earlier setup-only descriptions below are historical.

Prepared on the Oracle host on 2026-12-03 at `/home/ubuntu/swipies__ai_/payment`.

```text
payment/
├── atmos/  -> ../atmos payment system
├── payme/  (standalone Merchant API source and tests)
├── click/  (Shop API, tests, platform integration)
└── stripe/ (empty placeholder)
```

## Atmos

`atmos` is a relative symbolic link to the existing Atmos module, not a copied second installation. Existing files, credentials, service paths, frontend and payment routes remain in place. `atmos-payment.service` continues to run from the existing `atmos_payment_system/server` compatibility path. All three paths resolve to the same Atmos source. This avoids moving the existing Git submodule entry or changing the running service.

Do not replace the symlink with a separate copy or move the legacy directory without updating its service, watchdog and deployment scripts together.

## Payme

Source is in `payme/`; see [its README](payme/README.md). On 2026-12-04, a dedicated Node.js 24.23.0 runtime and `payme-payment.service` were enabled. The host's existing Node.js 20 is preserved. The public Merchant endpoint is `https://api.swipies.app/api/payme`; the module is mounted at `https://api.swipies.app/payments/payme/`. It currently runs in `setup` mode with RPC authentication and order creation disabled until actual cash-register keys are provided. Private configuration is in `/etc/swipies-payme/payme.env`, state is in `/var/lib/swipies-payme`. No Swipies license integration or real payment acceptance is enabled. Local development credentials and SQLite data are not uploaded.

When a test cash register is provided, configure Merchant ID, TEST_KEY and login in the private service environment, set `PAYME_MODE=sandbox` and a separate sandbox database, restart the service and complete the official Payme tests. The account contract is one required string field `order_id`, a single-use order. The payment page must be the official Payme checkout. See [server setup](payme/SERVER-SETUP.md).

## Click and Stripe

Click is implemented; see [its README](click/README.md). New Click checkout remains disabled pending external provider confirmation. Stripe is an empty placeholder.

## Click runtime update (2026-12-04)

`click/` now contains the Shop API integration and tests; it is no longer an empty placeholder. [Click README](click/README.md) describes active callback endpoints, private credentials, authoritative purchase fulfillment and tested frontend integration. New Click checkout is disabled pending provider callback registration and clarification of Merchant API error -12. No real Click payment is verified. Stripe remains empty.

## Payme sandbox keys configured (2026-12-04)

Payme now runs in sandbox mode; the earlier setup-only description is historical. Actual TEST_KEY and Merchant ID are in private runtime configuration, production key is stored separately and inactive. Three pending single-use orders were prepared for Payme team validation. See [verification state](../docs/knowledge-base/payme-sandbox-20261204.md).

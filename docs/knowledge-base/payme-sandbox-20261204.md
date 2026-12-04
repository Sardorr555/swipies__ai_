# Payme sandbox activation — 2026-12-04

Owner supplied Merchant ID and test/production keys and requested three pending orders for the Payme integration team. The existing isolated [Payme module](../../payment/payme/SERVER-SETUP.md) was switched from setup to sandbox. Application sources were not changed.

Endpoint: `https://api.swipies.app/api/payme`; Basic login `Paycom`; account is exactly `{ "order_id": "<UUID>" }`, a required string and single-use order. Merchant ID: `6b128818bb45dd5dbf7128f7`. New database: `/var/lib/swipies-payme/sandbox.sqlite`; previous setup database preserved.

Runtime config is `/etc/swipies-payme/payme.env` (root 0600), containing only the test key for Payme RPC. Production key is in `/etc/swipies-payme/production.env` (root 0600) and is not loaded by the service. Prior environment is backed up under the private `/etc/swipies-payme/backups` directory. No secrets were added to repository files or reports.

Three synthetic integration orders are prepared (not Swipies tariffs/licenses):

- `120f5e30-258f-470a-af5f-c8a2abf01a33` — `100000` tiyin (1000 UZS), pending.
- `d2d57664-42bc-4e31-beae-48bf3812cde5` — `200000` tiyin (2000 UZS), pending.
- `eedd6fd1-b773-48f2-bacd-d4259c8b1515` — `300000` tiyin (3000 UZS), pending.

All were pending without financial transactions or local entitlement activation when verified. A read-only CheckPerformTransaction returned allow:true for each using the issued TEST_KEY. Invalid key and production key were rejected by sandbox with -32504; wrong amount -31001 and nonexistent order -31050. GET and POST checkout generation matches the official test.paycom.uz origin, actual merchant, account.order_id and amount; no key appears in the checkout payload. These checks did not perform, cancel or consume the three orders. Orders may change status when Payme runs its tests.

The official Payme-driven sandbox test suite and full provider checkout are pending. No real charge, production acceptance or Swipies license/subscription grant is enabled. Main platform/Click and Atmos were not restarted. Current order status can be checked with the protected integration API; server-private report `/etc/swipies-payme/sandbox-validation-orders-20261204.json` contains IDs/amounts and validation results, without tokens or keys.

Reference: [official Payme sandbox preparation](https://developer.help.paycom.uz/pesochnitsa/). See [provider source](../../payment/payme/src/payme-service.mjs) and [configuration](../../payment/payme/src/config.mjs).

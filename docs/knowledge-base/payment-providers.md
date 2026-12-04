# Payment provider directory

Verified layout date: 2026-12-04.

Provider sources are grouped under [`payment/`](../../payment/README.md): `payme`, `atmos`, `click` and `stripe`. Atmos, Payme and Click have source code. Stripe remains an empty placeholder; current activation states are below.

[`payment/atmos`](../../payment/atmos) is a relative symlink to the original `atmos payment system` directory. The active Atmos service, legacy `atmos_payment_system` path, private configuration and public routes are preserved. There is one Atmos installation.

[`payment/payme`](../../payment/payme/README.md) contains the standalone Payme Merchant API module and its tests. It is not started, publicly routed, configured with actual keys or integrated with the platform billing. Host Node.js 20 is preserved; the Payme module requires a separate Node.js 24+ runtime. No developer `.env` or SQLite data is uploaded.

See [the directory decision](decisions/ADR-20261203-payment-provider-directory.md) for compatibility and scope. This filesystem change does not claim that official Payme sandbox transactions or live payments have been verified.


## Runtime update (2026-12-04)

The Payme service is now started in setup mode and its public endpoint is reachable. See [current runtime state](payme-runtime.md); actual cash-register keys and Payme sandbox validation remain pending.

## Click runtime update (2026-12-04)

Click is implemented in `payment/click` and loaded by the platform backend. The earlier empty-placeholder description is historical. Callbacks are live, keys private, and new checkout disabled pending Click setup confirmation; [current Click state](click-runtime.md). Payme remains setup-only, Atmos active and Stripe a placeholder.

## Payme sandbox update (2026-12-04)

Payme has moved from setup to sandbox using the issued cash-register test credentials. Three pending orders are ready for the Payme team; [current verification](payme-sandbox-20261204.md). Production acceptance and platform entitlement integration are not enabled.

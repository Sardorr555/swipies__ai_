# Click runtime — 2026-12-04

See the deployed [provider README](../../payment/click/README.md) for the contract, private configuration, operator steps and verification limits. Source: [provider blueprint](../../api/apps/click_app.py), [routes](../../payment/click/routes.py), [fulfillment](../../payment/click/platform.py), [repository](../../payment/click/repository.py).

Shop callbacks are active at `POST https://api.swipies.app/api/click/prepare` and `/api/click/complete`. Official hosted Click checkout is wired for subscriptions, licenses and advertiser deposits, but creation of new orders remains disabled (`CLICK_CHECKOUT_ENABLED=0`) until Click registers callbacks and confirms service credentials. Merchant API read-only status probe returned `-12: Неверные данные поставщика`; this is not proof of a Shop credential failure. The owner will forward the addresses and question to Click. No real payment has been confirmed.

Credentials are stored outside the repository at `/etc/swipies-click/click.env` (root 0600, directory 0700), plus a private copy inside the current backend container. Compose now mounts provider source and configuration read-only for future container recreation. Runtime flag changes require copying the config into the current container and restarting only `swipies-cpu`; details are in the provider README. Callbacks must remain available when new checkout is disabled.

New provider table: `click_payment_attempts`, additive only. Existing PaymentOrder/PaymentTransaction and entitlement models are reused; fulfillment commits atomically and idempotently after signed Complete. Browser return never grants access. Legacy Atmos entry points reject Click orders/external IDs.

Verification: 27 unit tests; three actual-model MySQL checks in a disposable schema (removed afterwards; license signer mocked); frontend Vite build and targeted lint; callback bad signature -1 and signed unknown order -5; unauthenticated create/status HTTP 401; private permissions and frontend secret scan passed. Atmos and Payme processes preserved. Browser checkout correctly requires login; authenticated UI and actual Click delivery/payment remain unverified. Requests identifying as Click pass; existing perimeter rejects Python-urllib/3.12 with 403, origin of restriction not identified.

Deployment backup: `/home/ubuntu/click-release-20261204-079204e6/backup`. No Git commit or push was performed. Changes are live workspace changes, so a future deployment must include these provider sources, blueprint, frontend changes, Compose mounts and Nginx snippet. Never replace the private config with example values.

## Current activation state (2026-12-08)

The owner saved Prepare/Complete URLs and Click checkout is now enabled (`CLICK_CHECKOUT_ENABLED=1`). Public route/signature checks and 27 isolated tests passed; the official payment window opens. Actual payment delivery/completion remains untested. The earlier disabled-state description is historical. [Verification details](click-activation-20261208.md).

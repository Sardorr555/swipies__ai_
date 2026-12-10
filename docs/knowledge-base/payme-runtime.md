# Isolated Payme runtime on Oracle

Verified: 2026-12-04.

The owner authorized runtime setup after source placement. `payme-payment.service` now runs with a dedicated Node.js 24.23.0 binary under `/opt/swipies-payme/`, using source in [`payment/payme`](../../payment/payme/README.md). System Node.js 20 and the existing Atmos service are preserved.

The verified public Merchant API endpoint is `https://api.swipies.app/api/payme`. The mounted module is `https://api.swipies.app/payments/payme/`, with its health route under `health`. Exact RPC routes and the mounted prefix are handled by `/etc/nginx/snippets/swipies-payme.conf`, included in the existing platform vhost. No DNS change or new hostname was required.

Private settings are root-owned in `/etc/swipies-payme/payme.env` (0600). SQLite state is private in `/var/lib/swipies-payme/`. The service runs as ubuntu, listens only on `127.0.0.1:4318`, is enabled at boot, and writes only to its state/temporary directories under the systemd sandbox.

Actual Payme Merchant ID and TEST_KEY have not been supplied. The service therefore runs in `setup` mode: all RPC authorization fails closed with `-32504`/HTTP 200, order creation is disabled, and public health reports `checkout_ready=false`. Empty passwords are never accepted. A generated private integration credential is not a Payme credential and is not exposed to the browser.

Validation: 30 tests passed on Windows and the Oracle runtime. Public POST checks succeeded for the direct endpoint, trailing-slash endpoint and mounted alias. The mounted UI and assets loaded in the browser without console errors. Public/private source files were not exposed, setup order creation returned 503, Atmos stayed on the same PID and returned HTTP 200, and the platform homepage remained HTTP 200.

See [server setup](../../payment/payme/SERVER-SETUP.md) for entering actual cash-register settings and the separate sandbox database. Official Payme sandbox scenarios, fiscal details, production acceptance and Swipies license activation remain pending. The dated source-directory record from 2026-12-03 documents the earlier placement state, not the current runtime state.

## Actual sandbox keys configured (2026-12-04)

The setup-only description above is historical. Owner-provided cash-register credentials are installed and sandbox is active in a separate SQLite database. Three pending single-use orders were created for the Payme team. Production credentials are stored separately and are not loaded by the sandbox service. [Current sandbox status and checks](payme-sandbox-20261204.md). Platform license/billing integration and live acceptance remain disabled.

## Production platform update (2026-12-10)

The Node runtime described above remains the approved isolated sandbox. Production now uses the main Python platform Merchant API at the same public `/api/payme` address with a separate production key and private auth router. See [production setup and validation](payme-production.md).

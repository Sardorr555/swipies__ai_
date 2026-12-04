# Payment runtime templates

These are the configurations currently installed on the Oracle host, captured on 2026-12-04. They contain no credentials. The paths and service user target the existing Oracle installation and must be reviewed when moving to another host.

- `payme-payment.service`: isolated Payme service using the separately installed official Node.js 24.23.0 runtime. It loads `/etc/swipies-payme/payme.env` and writes only private `/var/lib/swipies-payme` state. Source and runtime are separate; installing this unit alone does not install Node.js.
- `swipies-payme.conf`: include under the existing platform Nginx server, routing the Merchant API endpoint and isolated module to loopback port 4318.
- `swipies-click.conf`: include under that server, routing Shop API Prepare/Complete callbacks to the platform blueprint on loopback port 9380.

Install the Nginx snippets under `/etc/nginx/snippets/` and include them inside the existing platform server block. Preserve the existing TLS configuration and other locations. Validate with `sudo nginx -t` before reloading. The Payme unit belongs under `/etc/systemd/system/`; validate with `systemd-analyze verify`, then reload systemd if installing a unit. These files are already installed on the current server; publication does not require reinstalling or restarting it.

Actual credentials remain outside Git. Payme test runtime uses `/etc/swipies-payme/payme.env` (0600), production key is separately stored and inactive. Click uses `/etc/swipies-click/click.env` (0600). Use the provider `.env.example` files only as blank field lists. Never replace existing private configuration with templates.

Current state: Payme sandbox is active and three pending orders are prepared for the Payme team. Main-platform Payme fulfillment is not enabled. Click callback handlers are active but new checkout remains disabled pending Click registration/credential confirmation. Atmos continues using its existing installation through the `payment/atmos` relative symlink. Stripe is a placeholder.

Operational instructions: [Payme](../payme/SERVER-SETUP.md), [Click](../click/README.md), [Payme sandbox checks](../../docs/knowledge-base/payme-sandbox-20261204.md), [Click runtime](../../docs/knowledge-base/click-runtime.md).

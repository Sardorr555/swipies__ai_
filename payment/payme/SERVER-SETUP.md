# Oracle Payme service configuration

Prepared on 2026-12-04. Actual runtime verification is recorded separately after installation.

## Addresses

- Permanent Merchant API endpoint: `https://api.swipies.app/api/payme`
- Module UI and its own API: `https://api.swipies.app/payments/payme/`
- Health: `https://api.swipies.app/payments/payme/health`
- Required Account field: `order_id`, string, UUID of a module order; single-use account.

The direct Merchant endpoint and its trailing-slash variant route to the same isolated service. Existing Atmos routes and the platform application are preserved. No invented Payme window or card-entry form is used; when configured, checkout goes to the official Payme sandbox.

## Runtime and private settings

- Source: `/home/ubuntu/swipies__ai_/payment/payme`
- Service: `payme-payment.service`
- Private service environment: `/etc/swipies-payme/payme.env` (root-owned, mode 0600)
- Database directory: `/var/lib/swipies-payme` (private systemd state directory)
- Dedicated Node.js 24 runtime: `/opt/swipies-payme/`
- Reverse proxy snippet: `/etc/nginx/snippets/swipies-payme.conf`

System Node.js is preserved. The service binds only to `127.0.0.1:4318`, runs as `ubuntu`, and has read-only access to source. Only its private state and temporary directory are writable under the service sandbox.

## Initial state without Payme keys

The service runs with `PAYME_MODE=setup`. It exposes a reachable Merchant API endpoint but intentionally rejects authentication (`-32504`, HTTP 200), cannot create orders, and reports `checkout_ready=false`. This is not a successful Payme integration test and does not enable payment acceptance.

## Activate the actual sandbox after receiving the cash register

1. Obtain Merchant ID, TEST_KEY and the confirmed Basic-auth login from Payme. The current configured login is `Paycom`; change it if their team specifies another login.
2. Edit the private file on the server with `sudoedit /etc/swipies-payme/payme.env`. Do not paste credentials into repository files or chat logs.
3. Set `PAYME_MODE=sandbox`, the actual `PAYME_MERCHANT_ID`, `PAYME_TEST_KEY`, and `PAYME_LOGIN`. Set `DATABASE_PATH=/var/lib/swipies-payme/sandbox.sqlite`. Preserve `INTEGRATION_API_KEY`, `HOST`, `PORT` and `APP_BASE_URL`.
4. Run `sudo systemctl restart payme-payment.service`, then `sudo systemctl is-active payme-payment.service`.
5. Check the health URL: `mode=sandbox`, `checkout_ready=true`. This checks configuration, not confirmation by Payme.
6. Create a genuine test order using the protected integration API (the integration key stays on the server), then run all Merchant API scenarios in the official Payme sandbox, including repeats, wrong amount, cancellation and timeout. Test the official checkout only after Merchant API validation.

Production acceptance, fiscal data and Swipies license activation remain separate release steps. Live payments are not enabled by this module. A production KEY should not be placed into PAYME_TEST_KEY or used in the sandbox.

## Operations

```sh
sudo systemctl status payme-payment.service --no-pager
sudo journalctl -u payme-payment.service -n 50 --no-pager
sudo nginx -t
```

Logs are intentionally limited and must never include credentials. Back up the private state directory and secret configuration using the server's private backup process. Keep production and sandbox databases separate.

Node runtime source: [official Node.js downloads](https://nodejs.org/en/download). Payme test sequence: [official sandbox documentation](https://developer.help.paycom.uz/pesochnitsa/).

## Sandbox activation completed (2026-12-04)

Actual Merchant ID and TEST_KEY have been configured in the private systemd environment; mode is sandbox and database is `/var/lib/swipies-payme/sandbox.sqlite`. Production credentials are kept separately in `/etc/swipies-payme/production.env` (root 0600), which the service does not load. Three pending test orders are listed in private `/etc/swipies-payme/sandbox-validation-orders-20261204.json`; this report contains no credentials or order tokens. CheckPerformTransaction and GET/POST hosted-checkout parameters were verified. Official Payme test-suite execution is pending. Do not switch to production or enable platform entitlement grants from these sandbox events.

# ADR-20261204: Isolated Payme runtime with a cash-register setup mode

- **Status:** Accepted for the owner-authorized endpoint setup.
- **Date:** 2026-12-04.
- **Owner:** Sardor.
- **Affected paths:** `payment/payme`, dedicated systemd service/environment, separate Nginx include, knowledge base.
- **Commit/PR:** No Git commit or push requested.

## 1. Context

Payme needs the endpoint and Account schema before issuing cash-register credentials. The standalone source previously required credentials before it could start in sandbox mode. The existing host has Node.js 20 while this module requires Node.js 24; Atmos and the platform must remain running. The proposed payments hostname has no DNS record.

## 2. Alternatives

1. Replace global Node.js or modify Atmos: unnecessary risk to existing services.
2. Create a new payments hostname: requires DNS and certificate coordination before the requested endpoint can be provided.
3. Use a dedicated Node.js 24 runtime and narrow paths on the existing HTTPS hostname, with a setup state that cannot accept payments.

## 3. Decision

Install the official Node.js 24.23.0 binary in a separate directory after checking its official checksum. Run an unprivileged systemd service with private environment and SQLite state. Mount the module under `/payments/payme/` and preserve `/api/payme` as the permanent Merchant endpoint. Reload Nginx only after validation and wait for public route readiness after worker reload.

Add `PAYME_MODE=setup`: absence of a Payme key must never authenticate an empty password, RPC authorization is rejected even if a key value is accidentally supplied in setup mode, and new orders cannot be created. No dummy Payme credentials, checkout page imitation, real card transactions, licensing changes or database migrations in Swipies are enabled.

## 4. Verification and consequences

30 tests passed locally and on the target runtime, including setup authorization denial, mounted assets/callback paths, existing transaction behavior and official checkout construction. Public RPC/health, browser UI, secret-file denial and disabled order creation were verified. Atmos kept the same process and its health remained successful. The first route probe raced the Nginx reload and triggered rollback; the final activation waits for actual public JSON-RPC readiness.

The endpoint is available for cash-register configuration, not certified or enabled for actual Payme payments. Actual keys, sandbox tests, fiscal settings and Swipies purchase activation remain separate steps. Sandbox activation uses its own database namespace and state file.

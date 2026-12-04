# ADR-20261203: Common provider directory with the existing Atmos installation preserved

- **Status:** Accepted for the owner-requested directory layout; Payme runtime activation is pending.
- **Date:** 2026-12-03.
- **Owner:** Sardor.
- **Affected paths:** `payment/`, original `atmos payment system` directory, documentation.
- **Commit/PR:** No Git commit or push requested in this task.

## 1. Context

The owner requested a common `payment` directory for Payme, Atmos, Click and Stripe. Atmos is already running through `atmos_payment_system/server`. The original `atmos payment system` path is a tracked Git submodule entry and is referenced by service, watchdog and deployment scripts. Moving it would require broader compatibility changes.

## 2. Alternatives

1. Move Atmos and update every service/deploy path: introduces runtime and future-release risk for a source-layout task.
2. Copy Atmos: creates two code/configuration installations and makes the live source ambiguous.
3. Link `payment/atmos` to the original installation and add Payme source as an independent sibling: preserves the existing runtime and provides the requested common entry point.

## 3. Decision

Use a relative symlink `payment/atmos -> ../atmos payment system`. Place the existing isolated Payme module in `payment/payme`. Add only empty placeholders for Click and Stripe. Preserve private credentials, database files, Atmos code, the Atmos service and all public proxy configuration. Do not start Payme, change system Node.js, enable another provider, or connect purchases to Swipies as part of this directory change.

## 4. Verification and consequences

Verify that Atmos paths resolve to the same directory and inode, its service remains active with the same PID, and its local/public health routes remain successful. Verify every uploaded Payme source file against the local package without printing digests or secrets. Confirm Click and Stripe have no code and no local `.env` or data directory was uploaded.

This layout relies on the legacy Atmos directory remaining present. A future physical relocation must update its submodule metadata, service, watchdog and deployment scripts together. Payme still needs actual cash-register data, a separate Node.js 24 runtime and a verified HTTPS endpoint before sandbox or production use.

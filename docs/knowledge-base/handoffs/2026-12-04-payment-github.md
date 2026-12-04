# Payment source publication — 2026-12-04

Owner requested publication of all payment changes to GitHub. Source is prepared on `codex/payment-providers-payme-click`, based on `swipies_26`, in an isolated Git worktree. The main branch push workflow automatically deploys; this feature branch publishes source without triggering that deployment. Existing unrelated server files and private runtime configurations are excluded.

Included: common provider layout, compatibility Atmos symlink, standalone Payme implementation/tests, Click Shop API and atomic platform fulfillment, platform checkout/modal integration and gateway guards, Compose readonly mounts, actual secret-free Nginx/systemd templates and knowledge-base updates. Line endings of copied modified source are normalized back to the repository LF format; behavior is unchanged.

Payme is sandbox-only with the issued test credentials stored outside Git. Three pending orders have been created and passed direct authorization, account, amount and official checkout-parameter checks; official Payme-run validation remains pending. Click handlers are active and new checkout remains gated until Click confirms callbacks/service setup. Neither the private test/production keys nor databases, order tokens or secret files are published.

Previously verified: Payme 30 tests, Click 27 tests, three disposable-schema MySQL checks, frontend Vite build and targeted lint. Publication checks rerun the provider unit tests and inspect the staged diff/secret exclusions. The running server remains on its existing branch and retains the already deployed files; no reset, merge, automatic release or container restart is needed for publication.

Before merging/deploying later, preserve private `/etc/swipies-payme`, `/etc/swipies-click` and `/var/lib/swipies-payme`. Review [runtime templates](../../../payment/deploy/README.md), [Payme state](../payme-sandbox-20261204.md), [Click state](../click-runtime.md) and the existing deployment workflow. Do not enable production payments or fulfill platform purchases from Payme sandbox events.

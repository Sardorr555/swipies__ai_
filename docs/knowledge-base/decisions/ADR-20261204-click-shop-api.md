# ADR-20261204: Click Shop API with authoritative platform fulfillment

- **Статус:** Accepted
- **Дата решения:** 2026-12-04
- **Автор:** Codex, по поручению владельца
- **Связанные коммиты / PR:** Workspace deployment; no commit or push.
- **Затронутые модули:** `payment/click`, `api/apps/click_app.py`, platform payment and license gateway guards, checkout/modal/payment client, `docker/docker-compose.yml`.

## 1. Контекст и проблематика

The owner supplied Click integration credentials and requested operational checkout in Swipies. A hosted provider window is required. Tariffs, licenses and advertising credit must be granted only after provider confirmation, without duplicate grants on callback retries. Callback registration and service credential confirmation depend on the Click team.

## 2. Рассмотренные альтернативы

1. Standalone callback store: keeps provider isolated but cannot atomically grant platform purchases.
2. Browser return as payment confirmation: insufficient authentication of payment, rejected.
3. Isolated provider package using the existing platform database transaction: selected; minimal blueprint and guarded frontend integration, no second billing authority.

## 3. Принятое решение

Keep source in `payment/click`, loaded by the existing backend blueprint system. Use official signed Prepare/Complete Shop callbacks, authoritative server pricing, a dedicated attempt ledger and row locks. Grant purchase and mark paid in the same database transaction. Use only official Click hosted checkout; keep secrets in private host/container configuration. Separate callback enablement from new-order enablement so outstanding confirmations remain processable. Add readonly Compose mounts for provider code/config. See [implementation and exact operator instructions](../../../payment/click/README.md).

## 4. Последствия и верификация

27 unit tests and three disposable-schema MySQL checks passed; frontend build/lint and live route/auth/signature probes passed. No real charge or authenticated UI end-to-end check was performed. New checkout stays off pending external setup and clarification of Merchant API error -12; signed callbacks are live. Promos, refunds and automatic Merchant API reconciliation are outside this implementation. Fulfillment failure rolls back and returns -7 for retry/reconciliation. Operator restart is needed to load changed private configuration. See [runtime state](../click-runtime.md).

# База знаний Swipies RAGFlow

for the isolated Python runtime, encrypted Telegram delivery and deferred release.

> **Статус документа:** Актуален  
> **Дата последней проверки:** 2026-10-15  
> **Основная ветка разработки:** `test`  
> **Базовый релиз:** upstream RAGFlow `v0.27.2` (commit `a024bea0c`)

Добро пожаловать в инженерную базу знаний проекта **Swipies RAGFlow**. Этот каталог предназначен для онбординга инженеров и автономных ИИ-агентов. Все документы содержат подтверждённую информацию из кода, конфигураций и истории Git-коммитов.

---

## 🗺️ Маршрут чтения для нового участника (Reading Path)

Чтобы максимально быстро включиться в проект и не допустить архитектурных регрессий, рекомендуется следующий порядок изучения:

```mermaid
flowchart LR
    Step1["1. Обзор проекта<br/>project-overview.md"] --> Step2["2. Архитектура<br/>architecture.md"]
    Step2 --> Step3["3. Карта репозитория<br/>repository-map.md"]
    Step3 --> Step4["4. Текущее состояние<br/>current-state.md"]
    Step4 --> Step5["5. Окружение и запуск<br/>setup-and-development.md"]
    Step5 --> Step6["6. Решения и интеграции<br/>decisions/ & integrations.md"]
```

1. **[Назначение и границы проекта](project-overview.md)** (`project-overview.md`): Что такое Swipies, какие задачи решает, где заканчиваются границы системы и чем отличается от upstream RAGFlow.
2. **[Архитектура платформы](architecture.md)** (`architecture.md`): Системные уровни, потоки данных (RAG, Canvas, CRM Outbox, Ads), внешние сервисы и хранилища.
3. **[Карта репозитория](repository-map.md)** (`repository-map.md`): Назначение папок `api/`, `agent/`, `common/`, `internal/`, `rag/`, `web/` и ключевые файлы-точки входа.
4. **[Текущее состояние системы](current-state.md)** (`current-state.md`): Что работает стабильно, что находится в разработке, подтверждённые ограничения.
5. **[Локальная разработка и тестирование](setup-and-development.md)** (`setup-and-development.md`): Инструкции по запуску backend/frontend, настройки переменных окружения, команды валидации и тестов.
6. **[Интеграции](integrations.md)** (`integrations.md`): Внешние CRM (amoCRM, Bitrix24, 1С, HubSpot), хранилища, платежный шлюз Atmos, провайдеры моделей.
7. **[Реестр архитектурных решений (ADR)](decisions/README.md)** (`decisions/`): Почему система спроектирована именно так (криптография коннекторов, изоляция CRM, отказ от Go в бизнес-логике).
8. **[История выполненных работ](work-history.md)** (`work-history.md`): Хроника ключевых коммитов и вех проекта.
9. **[Известные ошибки и технический долг](known-issues.md)** (`known-issues.md`): Ошибки компиляции Go в upstream, открытые проблемы и способы обхода.
10. **[Планы и Roadmap](roadmap.md)** (`roadmap.md`): Ближайшие запланированные задачи.
11. **[Развертывание и CI/CD](deployment.md)** (`deployment.md`): Docker-образы, compose-файлы, GitHub Actions пайплайны.

---

## 📁 Структура каталога базы знаний

```text
docs/knowledge-base/
├── README.md                      # Настоящее оглавление и маршрут чтения
├── project-overview.md            # Концепция, миссия, возможности и границы
├── architecture.md                # Схемы компонентов, потоки данных, безопасность
├── repository-map.md              # Карта каталогов и ключевых модулей
├── setup-and-development.md       # Развёртывание, зависимости, запуск, тесты
├── current-state.md               # Статус реализации фичей, ограничения
├── work-history.md                # Подтверждённая история изменений и коммитов
├── roadmap.md                     # Ближайшие планы и вехи развития
├── known-issues.md                # Баги upstream, техдолг, способы воспроизведения
├── integrations.md                # Внешние системы, протоколы, креды без секретов
├── deployment.md                  # Docker-сборки, деплой, скрипты запуска
├── decisions/                     # Architecture Decision Records (ADR)
│   ├── README.md                  # Реестр решений
│   ├── ADR-001-connector-cryptography-fail-closed.md
│   ├── ADR-002-crm-subsystem-isolation.md
│   ├── ADR-003-ads-subsystem-decoupling.md
│   └── ADR-004-python-over-go-for-business-modules.md
├── handoffs/                      # Передача контекста между агентами
│   ├── README.md                  # Регламент передачи задач
│   └── 2026-10-15-crm-and-knowledge-base-handoff.md
└── templates/                     # Стандартные шаблоны документов
    ├── decision-template.md       # Шаблон ADR
    ├── task-report-template.md    # Шаблон отчёта о работе
    └── handoff-template.md        # Шаблон передачи контекста
```

---

## ⚡ Правила для авторов документации

- Любое утверждение должно ссылаться на исходный файл или коммит: например, [`api/utils/key_crypto.py`](../../api/utils/key_crypto.py).
- Все даты проверок фиксируются в формате ISO (например, `2026-10-15`).
- Значения секретов, паролей и токенов категорически запрещены.
- Документация обновляется одновременно с кодом в одном коммите / PR.

## External AI clients (swipies_26)

See [Agent access](agent-access.md) and [ADR-005](decisions/ADR-005-external-agent-access.md) for headless tenant management, automatic service-account registration and Plus/Pro-only branding removal.


See [ChatGPT OAuth](oauth-access.md) and [ADR-006](decisions/ADR-006-mcp-oauth.md) for the feature-gated OAuth connection, consent, PKCE and release procedure. Implemented locally on swipies_26; production enablement and actual ChatGPT verification are pending.

See [Landing administrator analytics](landing-admin-analytics.md) and [ADR-007](decisions/ADR-007-landing-period-reporting.md) for factual period comparisons, timezone grouping and filtered Excel/CSV exports. Implemented locally on swipies_26; deployment and live-provider checks are pending.


See [PostHog landing analytics](posthog.md) and [ADR-008](decisions/ADR-008-isolated-posthog-analytics.md) for the isolated administrator page, consent-gated official SDK and read-only confirmed conversion collector. Implemented and tested locally; real PostHog queries, diagnostic ingestion and the application reporting credential are verified. Production enablement and the real conversion journey are pending.


## Multi-landing acquisition (2026-11-08)

Published to production by owner authorization: protected `/admin/acquisition`, per-landing UTM campaigns,
fixed-origin CTA handoff and read-only account matching. Main public landing
unchanged; production release verified, main public landing unchanged. See [landing attribution](landing-acquisition.md)
and [ADR-009](decisions/ADR-009-multi-landing-attribution.md).


## Support landing (2026-11-09)

[Support landing](support-landing.md): published UZ/RU/EN, original brand and SVG
icons, shared acquisition admin, isolated hostname and certificate. Main site and
Sales are unchanged.


## Knowledge landing (2026-11-09)

[Knowledge landing](knowledge-landing.md): published UZ/RU/EN using Design-It
Editorial Design, interactive source excerpts, original brand and shared acquisition.
Main site, Sales and Support remain unchanged.


## Prepared Telegram analytics (2026-11-26)

[Telegram bot analytics](telegram-bot-analytics.md) and [ADR-011](decisions/ADR-011-telegram-bot-analytics.md) document the bot-scoped ledger, confirmed payments and revocable aggregate widgets. Combined with the CodeExec release; push authorized on 2026-11-26, production deployment deferred. See [handoff](handoffs/2026-11-26-telegram-analytics.md).


## Payment provider directory (2026-12-03)

Owner-requested source layout: [payment providers](payment-providers.md). Atmos remains the existing running installation through a relative symlink; standalone Payme source is placed without runtime activation. Click and Stripe are empty placeholders.


## Payme endpoint setup (2026-12-04)

Owner-authorized [isolated Payme runtime](payme-runtime.md) is active at `https://api.swipies.app/api/payme`, with its own Node.js 24 and private state. Cash-register credentials are pending; setup mode rejects RPC authorization and disables new orders. Atmos remains on its previous process. 30 tests and public route/browser checks passed.

## Click Shop API (2026-12-04)

[Click runtime](click-runtime.md) and [decision](decisions/ADR-20261204-click-shop-api.md): deployed callback handlers and purchase fulfillment, official hosted checkout integration. New Click payments remain gated until callback registration and service credentials are confirmed by Click.

## Payme sandbox activation (2026-12-04)

[Payme sandbox](payme-sandbox-20261204.md): actual issued test credentials configured, three pending orders prepared for Payme team testing. Real payments and platform fulfillment remain disabled.

## Checkout provider selection (2026-12-04)

[Checkout flow](checkout-flow.md) now starts with Atmos/Click/Payme selection in the pricing page theme, followed by the chosen payment step. Provider availability gates remain unchanged.

## Click checkout enabled (2026-12-08)

[Activation and verification](click-activation-20261208.md): owner saved the callback URLs; Click checkout flag enabled and public handlers verified. An actual payment remains untested.

## Payme production update (2026-12-10)

[Production Payme API](payme-production.md) is deployed after owner-confirmed test acceptance. Its official hosted window returned an unavailable supplier, so new Payme checkout is gated pending Payme activation/corrected identifiers. Atmos and Click remain available. Atomic platform fulfillment, production callbacks and the separate approved sandbox are ready. Six production RPC probes, 35 Payme tests, 27 Click tests, 30 Node tests, seven actual-model checks, build/lint and isolated browser checks passed. No actual charge was made.

## Meta messaging (2026-12-10)

See [Instagram Direct and WhatsApp](meta-channels.md) and [ADR](decisions/ADR-20261210-meta-channels.md) for the in-backend webhook, durable Redis queues and external activation dependencies.

## Official checkout correction (2026-12-11)

[Click transport and hosted Atmos checkout](checkout-hosted-fix.md): explicit HTTP purchase bodies fix the reproduced Click rejection; card/OTP forms were removed from both purchase entry points, authoritative quotes and official provider redirects are shared. The official Click page was verified. Atmos API connectivity currently times out from Oracle before authentication; its hosted handoff is implemented but not verified with a real provider draft. Payme remains gated. No charge was made.

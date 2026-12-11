# Текущее состояние системы (Current State)

## 2026-11-23: isolated CodeExec prepared, production release deferred

A separate staging source copy now exercises a platform-managed gVisor provider,
account limits, bounded data URI/multipart attachments and trusted Telegram upload.
Real synthetic photo/document delivery returned Telegram message IDs 32 and 33.
The existing production provider settings and channel binding are unchanged.
The owner explicitly deferred Git push and publication. See

> **Статус документа:** Актуален  
> **Дата последней проверки:** 2026-10-15  
> **Основная ветка:** `test` (commit `a9b3e9f28`)

---

## 1. Сводная матрица готовности компонентов

| Подсистема / Компонент | Статус реализации | Статус тестов | Ограничения и особенности |
| :--- | :---: | :---: | :--- |
| **Криптография коннекторов** | **Завершено** | 100% PASS (15/15) | AES-256-GCM + HKDF, ротация keyring, decrypt-only для дефолтов |
| **Маскирование в API** | **Завершено** | 100% PASS (мутация проверена) | Защита GET/POST/PATCH коннекторов от утечки в тело ответа |
| **CLI миграции учетных данных** | **Завершено** | Проверено `--dry-run` | `api/scripts/migrate_connector_credentials.py` |
| **CRM Ядро и Лицензионный гейт** | **Завершено** | 100% PASS | Требует `features: ["crm"]` в лицензии, fail-closed |
| **amoCRM / Kommo Адаптер** | **Завершено** | 100% PASS | OAuth2 с фехтованием версий `token_version` и Redis-локом |
| **Bitrix24 Адаптер** | **Завершено** | 100% PASS | Входящие вебхуки, 2 req/s лимитер, маскирование пути токена |
| **1С:Предприятие (Остатки)** | **Завершено** | 100% PASS | OData v3/v4, read-only вызовы баланса номенклатуры |
| **CRM Outbox Worker** | **Завершено** | 100% PASS | Лизинг записей, экспоненциальный бэкофф, дедупликация |
| **Агентские CRM-тулы** | **Завершено** | 100% PASS | `check_stock`, `create_incoming_lead`, `query_crm_records` |
| **CRM как Data Source (RAG)** | **Завершено** | 100% PASS | Индексация лидов, контактов, сделок в базы знаний |
| **Пользовательская телеметрия & Аналитика активности** | **Завершено** | 100% PASS | Сбор кликов, времени в модулях, DAU, отдельный раздел в админке |
| **Swipies Ads Engine** | **Завершено** | Проверено | 36 таблиц БД, 14 вкладок UI, спонсорские промпты для Free |
| **Atmos Payment & Billing** | **Завершено** | Проверено | Подписки, промокоды, DEV merchant (store_id 10577) |
| **Go-стек (`internal/`)** | **Частично** | CGO=0 PASS | Go-ветка требует `CGO_ENABLED=0` из-за багов CGO в upstream |
| **Защита Canvas DSL** | **Ограничение** | Требует внимания | DSL Canvas по-прежнему хранит обычные параметры нод в plaintext |

---

## 2. Подробный статус реализованных решений

### 2.1. Криптография и безопасность коннекторов (Commits `782f74d46`, `c407eb409`, `3bb88c257`)
- **Статус:** Полностью реализовано и влито в ветку `test`.
- **Файлы:** [`api/utils/key_crypto.py`](../../api/utils/key_crypto.py), [`internal/utility/crypto.go`](../../internal/utility/crypto.go), [`api/scripts/migrate_connector_credentials.py`](../../api/scripts/migrate_connector_credentials.py).
- **Результаты проверки:** Все 15 тестов в [`test/test_connector_security.py`](../../test/test_connector_security.py) проходят успешно.
- **Подтверждённые инварианты:**
  - Шифрование с незаданным, коротким (<32 символов) или дефолтным ключом немедленно прерывается (`InsecureSecretKeyError` / `ErrInsecureSecretKey`).
  - Чтение старых шифротекстов `enc:v1:` поддерживается без потерь.
  - Дефолтные тестовые ключи в переменной `RAGFLOW_SECRET_KEYS_ROTATION` работают исключительно на расшифровку исторических данных.
  - При отправке маскированного значения `********` в PATCH-запросе существующий секрет сохраняется в базе без перезаписи.

### 2.2. CRM v1 Интеграция (Commits `4612f87b4` — `6a35606d0`)
- **Статус:** Ядро, адаптеры, воркер и инструменты завершены и покрыты тестами.
- **Файлы:**
  - Модели: [`api/db/crm_models.py`](../../api/db/crm_models.py) (`TenantCRMConfig`, `CRMOutboxLead`, `CRMRecordCache`).
  - Сервис: [`api/db/services/crm_service.py`](../../api/db/services/crm_service.py).
  - Адаптеры: [`api/crm/clients/amocrm.py`](../../api/crm/clients/amocrm.py), [`bitrix24.py`](../../api/crm/clients/bitrix24.py), [`one_c.py`](../../api/crm/clients/one_c.py), [`hubspot.py`](../../api/crm/clients/hubspot.py).
  - Инструменты агента: [`agent/tools/check_stock.py`](../../agent/tools/check_stock.py), [`create_incoming_lead.py`](../../agent/tools/create_incoming_lead.py), [`query_crm_records.py`](../../agent/tools/query_crm_records.py).
  - Коннекторы баз знаний: [`common/data_source/amocrm_connector.py`](../../common/data_source/amocrm_connector.py), [`bitrix24_connector.py`](../../common/data_source/bitrix24_connector.py), [`onec_connector.py`](../../common/data_source/onec_connector.py), [`hubspot_connector.py`](../../common/data_source/hubspot_connector.py).
  - Воркер Outbox: [`rag/svr/crm_outbox_worker.py`](../../rag/svr/crm_outbox_worker.py).
- **Результаты проверки:**
  - `test_crm_foundations.py`: PASS.
  - `test_crm_amocrm.py`: PASS (эмуляция гонки обновления токенов с проверкой `token_version`).
  - `test_crm_bitrix24.py`: PASS (блокировка SSRF, DNS-pinning, ретраи при 429).
  - `test_crm_1c.py`: PASS (парсинг OData XML/JSON, маскирование базовой авторизации).
  - `test_crm_tool_and_outbox.py`: PASS (проверка лизинга и дедупликации).

### 2.3. Телеметрия и Аналитика активности пользователей (User Activity & Platform Telemetry)
- **Статус:** Полностью реализовано (Backend + Frontend SDK + Admin Panel Dashboard).
- **Файлы:**
  - Модель данных: [`api/db/telemetry_models.py`](../../api/db/telemetry_models.py) (`UserActivityEvent`).
  - Сервис агрегации: [`api/db/services/telemetry_service.py`](../../api/db/services/telemetry_service.py).
  - API эндпоинты: [`api/apps/telemetry_app.py`](../../api/apps/telemetry_app.py) (сбор), [`api/apps/user_activity_app.py`](../../api/apps/user_activity_app.py) (админка).
  - Frontend SDK: [`web/src/utils/telemetry.ts`](../../web/src/utils/telemetry.ts).
  - Admin Panel Dashboard: [`web/src/pages/admin/user-activity/index.tsx`](../../web/src/pages/admin/user-activity/index.tsx).
  - Маршрут: `/admin/user-activity` (пункт меню "Foydalanuvchilar Faoliyati & Telemetriya").
- **Результаты проверки:**
  - Тесты [`test/test_user_activity_telemetry.py`](../../test/test_user_activity_telemetry.py): 5/5 PASS.
  - Oxlint проверка TypeScript кода: 0 errors, 0 warnings.
- **Подтверждённые возможности:**
  - Автоматический учет времени пребывания в каждом модуле (Dwell time) и переходов между страницами.
  - Автоматический сбор кликов по кнопкам и интерактивным элементам с их метками.
  - Защита данных: автоматическое вырезание паролей, токенов и секретов из метаданных.
  - Дашборд в админ-панели: DAU, распределение времени по модулям (Donut Chart), рейтинг самых нажимаемых кнопок (Bar Chart), таблица активности пользователей, 24-часовой график активности и живая лента событий.

---

## 3. Известные ограничения и технический долг

1. **Открытый текст в Canvas DSL и MCP Server:**
   - Модели `UserCanvas.dsl` ([`api/db/db_models.py:1641`](../../api/db/db_models.py#L1641)) и `MCPServer.headers` ([`api/db/db_models.py:1682`](../../api/db/db_models.py#L1682)) хранят конфигурацию нод в нешифрованном виде.
   - **Решение в CRM:** Мы целенаправленно обошли эту уязвимость: секреты CRM не хранятся в нодах Canvas, а извлекаются на лету из зашифрованной таблицы `TenantCRMConfig` по `tenant_id`.
2. **Go Upstream Build:**
   - upstream репозиторий `infiniflow/ragflow` v0.27.2 содержит ошибки компиляции Go в `internal/dao/tenant_model_provider.go` и `internal/service/user.go`. В ветке `test` они исправлены локально, но сборка полного бинарника требует CGO и проприетарных библиотек `office_oxide`. Разработка бизнес-логики продолжается на Python.
3. **Bitrix24 OAuth:**
   - Для v1 интеграция с Битрикс24 работает через входящие вебхуки (`inbound webhooks`). Полноценное OAuth-приложение для коробочных порталов отложено на CRM v2.

## 2026-10-26 — external agent access on swipies_26

Added a Python MCP facade, authenticated operation discovery, isolated Free service-account bootstrap and a stdio client that registers/reconnects without a browser. Branding omission requires an active persisted Plus/Pro subscription. See [implementation and release conditions](agent-access.md). After the owner updated the server, a repeat live audit confirmed the model-type correction: chatbot inference, document parsing to DONE with a chunk, embedding retrieval, and a document-grounded RAG reply with references all passed. MCP CRUD, repeated uploads, Free attribution, persisted agent attribution, tenant isolation and both official-SDK transports also passed. The run logged 94 successful assertions and no failures; test resources were deleted. See [repeat live audit](handoffs/2026-10-26-live-recheck.md). Paid-account runtime attribution and actual external database/OAuth connections remain untested. No schema migration or Go implementation was added.

### Pre-rebuild validation (2026-10-26)

A further owner-requested verification passed 94 live assertions and 236 local regression tests, including connector security, branding, CRM adapters/outbox and telemetry. Test resources were deleted. Application code required no further changes. Docker CLI is unavailable locally, so fresh image builds and Compose validation are left to the owner's manual rebuild. See [pre-rebuild validation](handoffs/2026-10-26-pre-rebuild-validation.md) for named suites and scope limits.


### Pro runtime verification and OpenAI API correction (2026-10-27)

The owner upgraded the existing synthetic test account A to Pro. Live MCP CRUD,
multipart upload/download, parsing, embedding retrieval, document-grounded RAG,
SSE and official SDK stdio/HTTP transports passed. Agent/model/RAG replies and
history were unbranded on Pro; the independent Free control retained attribution.
Cross-tenant access was denied and disposable resources were deleted. The final
account still reports Pro, unlimited expiry and 512 credits.

The live OpenAI-compatible completion endpoint failed with a missing `LLMType`
import. The import is corrected in `api/apps/restful_apis/openai_api.py`; four
full-handler policy/streaming regression cases reproduce the original failure
and now pass. The combined targeted regression run reports **95 passed**. This
correction still requires deployment and a repeat live OpenAI completion check.

Ads read-only REST endpoints under `/v1/ads/*` passed; no campaigns or financial
actions were created. Ads is outside the current MCP operation catalog. Real CRM
connections and paid advertising delivery were not tested. See the
[Pro verification report](handoffs/2026-10-27-pro-live-verification.md).


### Successful production deployment (2026-10-27)

GitHub Actions run [40404173859](https://github.com/Sardorr555/swipies__ai_/actions/runs/40404173859)
completed successfully, including the public HTTPS manifest check. SSH confirmed
deployed commit `1bf4ac518` and a clean checkout. The OpenAI-compatible API now
passes nonstream and SSE requests on production. The application verification
logged 111 passing checks after the application release and 12 passing smoke
checks after the final workflow correction; disposable resources were deleted.
The test account remains Pro with 512 credits. Existing server configuration was
preserved, MySQL's Compose profile is explicit for deploy/rollback, and the
public probe uses the verified SwipiesAgent User-Agent. The CRM worker is running;
real external CRM delivery and paid Ads delivery remain unverified. See the
[release report](handoffs/2026-10-27-successful-autodeploy.md).


### Public external AI discovery (2026-10-27)

The public cloud landing now documents external MCP/API control on EN/RU/UZ.
Start at https://swipies.app/llms.txt or the human guide
https://swipies.app/agents.html. Machine discovery and a gateway-only OpenAPI
contract are linked from the homepage; the stdio client is downloadable as
plaintext with save-as instructions. Eight static HTTPS assets are verified.
This release does not change platform runtime or expand its MCP scope. See the
[landing release report](handoffs/2026-10-27-agent-access-landing.md).


### Codex / Claude Code / Cursor setup guide (2026-10-27)

The public homepage and /agents.html now include an EN/RU/UZ generator for
client-specific stdio commands or Cursor JSON, with PowerShell/POSIX quoting,
local path validation and copy feedback. It collects no keys, does not install
connections and retains no entered path. See the
[setup release report](handoffs/2026-10-27-client-setup-landing.md).


### Primary portal routing (2026-10-28)

The `swipies_26` working tree removes the retired portal from authentication,
Ads return navigation, checkout return URLs, deployment helpers and Nginx
templates. API portal users now stay on `api.swipies.app`; existing app and
custom installations preserve their origins. Validation: 45 frontend tests,
7 mocked payment tests and a successful production frontend build. This fix
is being published with owner authorization; verify the deployment workflow
before claiming live success. See the [routing report](handoffs/2026-10-28-primary-portal-routing.md)
for release requirements and the local Bash/Nginx validation limitation.


### Direct HTTPS automatic onboarding (2026-10-28)

Public instructions now prioritize automatic Free registration through existing
authorized HTTPS/code tools; installing a host MCP connection is optional for
this path. A new isolated Free identity passed 17 live assertions through
document-grounded chatbot replies, attribution and reconnect. Test resources
were removed. See the [release record](handoffs/2026-10-28-direct-https-agent-onboarding.md)
for exact scope and publication procedure. Runtime endpoints and permissions
are unchanged; Ads/admin/payment exclusions remain.


### ChatGPT OAuth connection (2026-10-29)

Local implementation on swipies_26 adds OAuthLib code/S256 PKCE, resource/server discovery, bounded ChatGPT CIMD/DCR, explicit owner/Free consent and encrypted Redis grants with rotating refresh/revocation. API-key clients retain their previous behavior. The flag defaults off. No production change or actual ChatGPT connection has been performed. Validation and release requirements are in [oauth-access.md](oauth-access.md).

### Landing admin period comparison (2026-10-31)

Local changes on swipies_26 add factual current/reference metrics, hour/day/week/month timezone groups, filtered/paginated traffic/users/leads/UTM and complete Excel/CSV exports with date/search metadata. New reporting routes require a current platform superuser and preserve normal login/email verification. Payment reporting uses creation date/current PAID status, deduplicates mirrors and excludes advertiser deposits. No schema migration or production deployment has been performed. See [implementation, validation and release notes](landing-admin-analytics.md).


### Isolated landing PostHog analytics (2026-11-08)

Local implementation adds an optional official SDK, anonymous consent receipt, private confirmed-conversion outbox, protected `/admin/posthog` page and server-only `query:read` reports. Existing landing presentation/auth/analytics are preserved. Defaults are disabled, keys are not invented and no production deployment is authorized. Validation: 73 Python tests and 10 isolated browser tests, including the actual CDN SDK privacy hook. Payment comparison is explicitly unavailable when old creation-time reports cannot match confirmation time. See [PostHog configuration and limits](posthog.md) and [ADR-008](decisions/ADR-008-isolated-posthog-analytics.md).


PostHog account verification on 2026-11-08: official plugin access to project 718705 (US) is confirmed, Replay is off, and all seven application SQL queries execute successfully on the empty real project. The public capture configuration is saved only in the ignored local `.env`, with collection disabled. The owner subsequently supplied the separate server reporting key; the application's own authenticated report endpoint completed all seven real Query API calls. Actual production conversion verification and enablement remain pending. See the connected-account section in [posthog.md](posthog.md).

PostHog diagnostic follow-up: two labeled test/internal diagnostics confirmed Capture API delivery and exclusion from working reports; the second also confirmed no GeoIP enrichment. IP persistence and replay console recording are disabled in the actual PostHog project; Replay remains off. Browser/server payloads now disable GeoIP explicitly, and rate-limit cooldown supports a full hour. This does not enable or deploy the landing. Validation remains 73 Python + 10 browser tests.

PostHog application credential verification: the supplied reporting key is saved only in the ignored local `.env`; the isolated native-auth report endpoint returned HTTP 200 / ready using the actual provider transport, unauthenticated calls were denied and no key appeared in the browser response. No capture daemon was started. `POSTHOG_ENABLED=0` and the production landing remain unchanged. Deployment and production registration/payment verification still require a separate owner instruction.


## Multi-landing acquisition (2026-11-08)

Published to production by owner authorization: protected `/admin/acquisition`, per-landing UTM campaigns,
fixed-origin CTA handoff and read-only account matching. Main public landing
unchanged; production release verified, main public landing unchanged. See [landing attribution](landing-acquisition.md)
and [ADR-009](decisions/ADR-009-multi-landing-attribution.md).


## Main provider security hotfix (2026-11-27)

Owner authorized release on `swipies_26`: tenant-scoped provider management, write-only non-admin credential responses, authorized global/legacy chat model IDs and localized upgrade labels. See [release handoff](handoffs/2026-11-27-main-provider-security.md).
## Prepared Telegram analytics (2026-11-26)

[Telegram bot analytics](telegram-bot-analytics.md) and [ADR-011](decisions/ADR-011-telegram-bot-analytics.md) document the bot-scoped ledger, confirmed payments and revocable aggregate widgets. Combined with the CodeExec release; push authorized on 2026-11-26, production deployment deferred. See [handoff](handoffs/2026-11-26-telegram-analytics.md).

## 2026-11-27 — model catalog, subscription access and shared analytics scrolling

See [model catalog and subscription access](model-catalog-and-subscriptions.md) for provider API discovery, independent Plus/Pro permissions, runtime enforcement and the mobile shared-page scrolling fix.


## Payment provider directory (2026-12-03)

Owner-requested source layout: [payment providers](payment-providers.md). Atmos remains the existing running installation through a relative symlink; standalone Payme source is placed without runtime activation. Click and Stripe are empty placeholders.


## Payme endpoint setup (2026-12-04)

Owner-authorized [isolated Payme runtime](payme-runtime.md) is active at `https://api.swipies.app/api/payme`, with its own Node.js 24 and private state. Cash-register credentials are pending; setup mode rejects RPC authorization and disables new orders. Atmos remains on its previous process. 30 tests and public route/browser checks passed.

## Click payment integration (2026-12-04)

Deployed [Click Shop API](click-runtime.md) for subscriptions, license purchases and advertiser deposits. Callback signatures and authenticated status endpoints verified; no real charge verified. Official checkout remains disabled until Click confirms callback registration and clarifies Merchant API error -12. Atmos and Payme services remain active; Payme still requires cash-register keys.

## Payme sandbox configured (2026-12-04)

The isolated Payme service now runs in sandbox mode with the issued Merchant ID and TEST_KEY. Three pending orders are prepared for Payme team validation. Test-key authorization, amount/order errors and official GET/POST checkout parameters passed direct endpoint checks; the official Payme-driven test suite is still pending. Production key is stored separately and inactive. [Details](payme-sandbox-20261204.md).

## Checkout UI update (2026-12-04)

[Provider selection checkout](checkout-flow.md) is deployed: three payment choices before card entry, pricing-theme appearance and a separate Atmos step with plan/period preserved. Browser fixture checks and production build/lint passed. Click/Payme availability gates remain unchanged.

## Click activation update (2026-12-08)

Click checkout is enabled after the owner reported saving the callback URLs. Public signature/account checks, installed-code unit tests and the official hosted window passed. No real payment was made. Payme remains an isolated sandbox. [Details](click-activation-20261208.md).

## Payme production update (2026-12-10)

[Production Payme API](payme-production.md) is deployed after owner-confirmed test acceptance. Its official hosted window returned an unavailable supplier, so new Payme checkout is gated pending Payme activation/corrected identifiers. Atmos and Click remain available. Atomic platform fulfillment, production callbacks and the separate approved sandbox are ready. Six production RPC probes, 35 Payme tests, 27 Click tests, 30 Node tests, seven actual-model checks, build/lint and isolated browser checks passed. No actual charge was made.

## Meta messaging candidate (2026-12-10)

Instagram Direct and WhatsApp Cloud API are implemented inside Quart. 22 isolated unit tests, the actual route loader and 21 actual Redis/MySQL/assistant checks passed. External Meta credentials, callback registration and live delivery remain unverified. See [operations](meta-channels.md).


## Meta messaging deployment (2026-12-11)

Owner explicitly authorized production installation, nginx reload and the API restart. Eight module/test/documentation/example files and a mode-0600 ignored private dotenv were installed. Public health returned 200, challenge returned 12345, wrong verify token returned 403, forged/missing signatures returned 401, existing chat authentication and frontend remained operational. App Secrets/tokens are still empty, so incoming POSTs fail closed. Meta subscription and live-message tests remain pending. No Git push or container recreation. See [Meta channels](meta-channels.md).


## Meta real-secret verification (2026-12-11)

Actual App Secret and random verify token are installed in the closed env, API restarted, and real-secret public signed synthetic IG/WA events passed with real background assistant sessions and deduplication. Channel access tokens and subscriptions are still absent. WhatsApp terms and channel-access authorization await the owner. See [Meta channels](meta-channels.md).

## Official checkout correction (2026-12-11)

[Click transport and hosted Atmos checkout](checkout-hosted-fix.md): explicit HTTP purchase bodies fix the reproduced Click rejection; card/OTP forms were removed from both purchase entry points, authoritative quotes and official provider redirects are shared. The official Click page was verified. Atmos API connectivity currently times out from Oracle before authentication; its hosted handoff is implemented but not verified with a real provider draft. Payme remains gated. No charge was made.

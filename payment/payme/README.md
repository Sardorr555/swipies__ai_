# Отдельный платёжный модуль Payme для будущего подключения к Swipies

> Current production state (2026-12-10): Click is enabled; Payme production API is deployed but customer checkout is gated because its official page reports an unavailable supplier. Payme callbacks use atomic platform fulfillment and a private production key; Node remains the approved sandbox. See [production configuration and verification](../../docs/knowledge-base/payme-production.md). Earlier setup-only descriptions below are historical.

Модуль работает отдельно от Swipies: собственный сервер, интерфейс, SQLite и тесты. Никакие файлы, аккаунты и лицензии Swipies не изменяются. В каталоге приведены вымышленные товары и цены.

## Серверная настройка

Для первичной настройки кассы предусмотрен `PAYME_MODE=setup`: нужен HTTPS `APP_BASE_URL` и приватный `INTEGRATION_API_KEY`, данные кассы могут отсутствовать. В этом режиме все попытки авторизации Merchant API отклоняются с `-32504`, создание заказов отключено, а `/health` возвращает `checkout_ready=false`. Пустой пароль не принимается.

Путь в `APP_BASE_URL` поддерживается: например, `https://api.swipies.app/payments/payme`. Интерфейс, его API, checkout и URL возврата остаются внутри этого пути. Дополнительно существует прямой RPC alias `/api/payme`, который reverse proxy может использовать как постоянный адрес кассы.

На Oracle конфигурация службы хранится отдельно от кода: `/etc/swipies-payme/payme.env`, база — в `/var/lib/swipies-payme/`, служба — `payme-payment.service`. Подробности и порядок активации описаны в [SERVER-SETUP.md](SERVER-SETUP.md).

**Платёжное окно всегда должно быть официальным окном Payme.** Собственного экрана Payme, формы ввода карты и браузерной имитации оплаты в проекте нет. Тестовой кассы у владельца пока нет: интерфейс выбора системы доступен, но переход к Payme отключён до добавления Merchant ID и TEST_KEY. Проверка реального взаимодействия с Payme остаётся до получения кассы, настройки публичного HTTPS endpoint и запуска тестов Payme.

## Быстрый запуск

Нужен Node.js 24 или новее. Дополнительных npm-пакетов нет, `npm install` не требуется. Node.js 24.0 может выводить предупреждение об экспериментальном `node:sqlite`; модуль использует именно встроенную SQLite.

Windows: откройте **start.cmd**. Либо выполните в папке проекта:

```powershell
npm.cmd run setup
npm.cmd start
```

Откройте [http://127.0.0.1:4318](http://127.0.0.1:4318). Остановка — Ctrl+C.

1. Выберите демонстрационный тариф или лицензию.
2. Откроется страница выбора платёжной системы. Click и Atmos показаны отключёнными, их интеграции здесь нет.
3. Без данных кассы Payme показан статус «Payme пока не настроен». Собственное платёжное окно вместо официального не открывается.
4. После настройки sandbox кнопка направляет на **официальную** тестовую платёжную форму `https://test.paycom.uz`. После неё пользователь возвращается на страницу результата модуля.

Локальную обработку платежа можно проверить отдельно, без окна оплаты. Пока сервер запущен, выполните во втором терминале:

```powershell
npm.cmd run verify-local
```

Команда имитирует запросы Payme к локальному endpoint с локальным ключом, создаёт тестовый заказ, подтверждает его, проверяет повтор и отмену. Она не обращается к серверам Payme. Покупателю такая команда или симуляция недоступна.

`setup` создаёт `.env` со случайными ключами для проверки backend и не перезаписывает существующий файл. Это не ключи Payme. База создаётся в `data/demo.sqlite`. Все операции сохраняются между запусками. Локальная проверка разрешена только на loopback; для публикации используется режим `sandbox`. Ключи не передаются браузеру и не печатаются в журнале. Полные ссылки на заказы дают доступ к просмотру соответствующего заказа; считайте их приватными.

## Что реализовано

- Сценарий «покупка → выбор системы → официальное окно Payme → результат», переход к Payme включается после настройки кассы.
- Все шесть методов Merchant API на `POST /api/payme`.
- Basic-аутентификация с настраиваемым логином, ответами JSON-RPC и HTTP 200 для ошибок протокола.
- Проверка заказа и суммы в целых тийинах по серверным данным. Один сум = 100 тийинов.
- GET-ссылка и POST-форма для чека Payme.
- Постоянное хранение транзакций, резервирование заказа и запрет двух активных оплат одного заказа.
- Повторные `CreateTransaction`, `PerformTransaction` и `CancelTransaction` без повторного создания побочных эффектов.
- Отмена неоплаченной транзакции через 12 часов от времени Payme; проверка таймаута при запросах и фоновая проверка раз в минуту.
- Отмена после проведения: состояние `-2`, отключение локального доступа и событие отмены.
- `GetStatement`: отбор по времени создания в Payme, обе границы включены, сортировка по возрастанию.
- Транзакция БД объединяет подтверждение, локальный доступ и событие для будущей интеграции.
- Разделение данных симулятора и песочницы: база привязана к режиму, в sandbox также к Merchant ID. При несовпадении сервер требует другую базу.

Команда `verify-local` и HTTP-тесты проверяют Merchant API endpoint без подмены платёжной страницы. Экран возврата читает состояние с сервера; параметры URL никогда не подтверждают оплату. Если касса не настроена, API checkout возвращает HTTP 503, не локальную ссылку оплаты.

## Переход в настоящую песочницу Payme

Сначала получите тестовую веб-кассу Payme. Нужны её Merchant ID, TEST_KEY и согласованный логин Basic-аутентификации (в примере стоит `Paycom`; подтвердите его для своей кассы).

Измените локальный `.env`, не публикуя ключ:

```dotenv
PAYME_MODE=sandbox
HOST=127.0.0.1
PORT=4318
APP_BASE_URL=https://your-test-payments-domain.example
DATABASE_PATH=./data/sandbox.sqlite
PAYME_MERCHANT_ID=YOUR_ACTUAL_24_CHARACTER_MERCHANT_ID
PAYME_LOGIN=Paycom
PAYME_TEST_KEY=YOUR_ACTUAL_TEST_KEY
INTEGRATION_API_KEY=KEEP_THE_GENERATED_PRIVATE_SERVER_KEY
```

Это пример с заполнителями, а не рабочие данные кассы. Ключ симулятора с префиксом `local-simulator-` специально отвергается в sandbox. Рабочие платежи (`live`) в модуле отключены.

1. Предоставьте публичный HTTPS адрес, который проксирует запросы к этому серверу. `localhost` недоступен серверам Payme. Публичный сервер или туннель этим проектом не развёрнут.
2. В настройках кассы укажите endpoint: `https://your-test-payments-domain.example/api/payme`.
3. Укажите поле Account **`order_id`**, тип — строка; модель счёта — **одноразовый заказ**. ID заказа берётся из ответа создания заказа, а не из ID товара.
4. Замените значения примера в `.env` фактическими и перезапустите сервер.
5. Проверьте Merchant API в [песочнице Payme](https://test.paycom.uz), включая неверную авторизацию, неверную сумму, неизвестный заказ, повторы, проведение и отмену. После этого проверьте переход на тестовую платёжную форму.

В sandbox ссылки и формы отправляют чек только на `https://test.paycom.uz`. Секретный TEST_KEY используется исключительно для проверки входящих запросов, в checkout попадают Merchant ID, заказ, сумма и URL возврата.

## Контракт будущей интеграции с Swipies

Это серверный API. Значение `INTEGRATION_API_KEY` хранится на backend Swipies и передаётся как `Authorization: Bearer ...`. В браузер его помещать нельзя.

### Создание заказа

```http
POST /api/integration/orders
Authorization: Bearer <INTEGRATION_API_KEY>
Content-Type: application/json

{
  "external_order_id": "swipies-order-001",
  "customer_id": "swipies-user-123",
  "product_id": "pro-month",
  "title": "Pro на один месяц",
  "amount_tiyin": 14900000
}
```

Цену и пользователя определяет авторизованный backend Swipies. Все поля обязательны. Идентификаторы и заголовок ограничены 200 символами, сумма — положительное целое число до 100000000000 тийинов.

Ответ содержит `id`, `checkout_url`, `status`, `external_order_id`, `customer_id`, `product_id`, `amount_tiyin` и локальный статус доступа. Направьте браузер на **полный** `checkout_url`, включая `#token=...`. Токен находится во фрагменте URL, который браузер не отправляет веб-серверу в адресе запроса. Клиент передаёт его заголовком `X-Order-Token` только для API конкретного заказа.

Повтор с тем же `external_order_id` и теми же данными возвращает прежний заказ. Изменение цены, пользователя, товара или заголовка при том же ID возвращает HTTP 409. Если пользователь покупает ещё раз, создаётся новый внешний ID заказа.

### Чтение результата backend-сервером

```http
GET /api/integration/orders/<id>
Authorization: Bearer <INTEGRATION_API_KEY>
```

Либо читайте сохранённый журнал событий:

```http
GET /api/integration/events?after=0
Authorization: Bearer <INTEGRATION_API_KEY>
```

```json
{
  "events": [
    {
      "id": 1,
      "type": "payment.paid",
      "created_at": 1795800000000,
      "order_id": "<module-order-id>",
      "external_order_id": "swipies-order-001",
      "customer_id": "swipies-user-123",
      "product_id": "pro-month",
      "amount_tiyin": 14900000,
      "payme_id": "<payme-transaction-id>",
      "transaction_id": "<module-transaction-id>",
      "state": 2,
      "reason": null
    }
  ],
  "next_cursor": 1,
  "has_more": false
}
```

В пачке до 100 событий. Следующий запрос использует `next_cursor`. События не удаляются чтением; запрос с прежним курсором вернёт их повторно. При будущей интеграции backend Swipies должен записывать обработанный ID события, выдачу доступа и курсор атомарно в своей базе. Доступ выдаётся на `payment.paid`, `state=2`. Отмена `payment.cancelled`, `state=-2` должна отменять именно выдачу этого заказа; `state=-1` означает отмену неоплаченной попытки и не должна отключать другую подписку пользователя. Старые и новые покупки нельзя смешивать по одному customer_id.

**Сам модуль не изменяет лицензии Swipies.** Он сохраняет локальное право доступа и предоставляет события для будущего обработчика. Доставки webhook в Swipies и автопродления подписок здесь нет.

### API интерфейса

| Endpoint | Назначение |
| --- | --- |
| `GET /api/config` | Режим, демонстрационный каталог, доступные системы; без секретов |
| `POST /api/orders` | Демонстрационный заказ; тело только `{ "product_id": "demo-pro-month" }` |
| `GET /api/orders/:id` | Статус заказа; требуется `X-Order-Token` |
| `POST /api/orders/:id/checkout` | Тело `{ "provider": "payme", "method": "GET" }`; требуется токен |
| `POST /api/orders/:id/checkout` | Для POST-чека укажите `"method": "POST"`; ответ содержит `action` и `fields` |
| `GET /health` | Доступность сервера и БД |

При POST-чеке создайте обычную HTML-форму с `method=POST`, `action` и скрытыми полями из ответа, затем отправьте её браузером. Не отправляйте TEST_KEY в форму. Интерфейс по умолчанию использует GET.

## Проверки

```powershell
npm.cmd test
```

Проверяются сервис платежей и реальные HTTP запросы к локальному серверу: шесть методов, суммы и авторизация, повторы и конкурирующие оплаты, timeout, отмены, rollback при отказе БД, перезапуск БД, подделка возврата, API интеграции, GET/POST checkout только на официальном домене, отсутствие собственного окна Payme и запрет перехода без кассы. Тесты не подключаются к Payme, не списывают деньги и используют отдельные временные БД.

## Границы готовности

Готово для локальной проверки и дальнейшей интеграции. **Не проходил сертификацию или sandbox-тестирование Payme**, поскольку касса не предоставлена. Перед настоящим запуском нужны согласование кассы и её поля Account, проверка фискальных данных вашего товара и требований к фискализации, SSL/прокси и резервное копирование БД. `SetFiscalData` и фискальные реквизиты товаров не добавлены: настоящих реквизитов не предоставлено. Собственные реквизиты нельзя заменять вымышленными.

SQLite хранится на локальном диске; не размещайте рабочий файл на сетевом диске и не запускайте отдельные копии базы как общий биллинг. Для общей инфраструктуры Swipies позже можно заменить Repository на её транзакционную БД, сохранив сервис и API-контракт.

## Официальные источники

Проверено по документации Payme 28 ноября 2026 года:

- [Настройка взаимодействия](https://developer.help.paycom.uz/nastroyka-vzaimodeystviya/), [протокол](https://developer.help.paycom.uz/protokol-merchant-api/), [аутентификация](https://developer.help.paycom.uz/protokol-merchant-api/skhema-vzaimodeystviya/).
- [CheckPerformTransaction](https://developer.help.paycom.uz/metody-merchant-api/checktransaction/), [CreateTransaction](https://developer.help.paycom.uz/metody-merchant-api/createtransaction/), [PerformTransaction](https://developer.help.paycom.uz/metody-merchant-api/performtransaction/).
- [CancelTransaction](https://developer.help.paycom.uz/metody-merchant-api/canceltransaction/), [CheckTransaction](https://developer.help.paycom.uz/metody-merchant-api/checkperformtransaction/), [GetStatement](https://developer.help.paycom.uz/metody-merchant-api/getstatement/).
- [GET](https://developer.help.paycom.uz/initsializatsiya-platezhey/otpravka-cheka-po-metodu-get/), [POST](https://developer.help.paycom.uz/initsializatsiya-platezhey/otpravka-cheka-po-metodu-post/), [порядок тестирования](https://developer.help.paycom.uz/pesochnitsa/).

У страниц CheckPerformTransaction и CheckTransaction в опубликованной документации заголовки и URL переставлены; ссылки выше соответствуют фактическому содержимому страниц на дату проверки.

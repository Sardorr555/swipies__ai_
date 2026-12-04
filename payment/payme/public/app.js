'use strict';
const basePath = new URL(document.currentScript.src).pathname.replace(/\/app\.js$/, '');
const pagePath = location.pathname.slice(basePath.length) || '/';
const $ = id => document.getElementById(id);
const money = value => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(value / 100);
const stateLabels = { pending: 'Ожидает оплаты', paid: 'Оплачен', refunded: 'Отменён после оплаты' };
let config, orderId, token, currentOrder, poll, pollCount = 0;
function error(message) { $('error').textContent = message; $('error').hidden = false; $('error').focus(); }
function clearError() { $('error').hidden = true; }
async function api(path, options = {}) {
  const response = await fetch(basePath + path, { ...options, headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Order-Token': token } : {}), ...options.headers } });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Не удалось выполнить запрос.');
  return result;
}
async function busy(button, action) {
  button.disabled = true; button.setAttribute('aria-busy', 'true'); clearError();
  try { await action(); } catch (e) { error(e.message); }
  finally { button.disabled = false; button.removeAttribute('aria-busy'); }
}
function credentialsFromUrl() {
  token = new URLSearchParams(location.hash.slice(1)).get('token');
  const match = location.pathname.match(/\/(?:checkout|return)\/([a-f\d-]{36})$/);
  orderId = match?.[1];
  if (orderId && token) sessionStorage.setItem(`payment:${orderId}`, token);
  if (orderId && !token) token = sessionStorage.getItem(`payment:${orderId}`);
}
function renderCatalog() {
  $('catalog-view').hidden = false;
  for (const [index, product] of config.catalog.entries()) {
    const card = document.createElement('article');
    card.className = `product-card${index === 1 ? ' featured' : ''}`;
    const kind = document.createElement('span'); kind.className = 'eyebrow'; kind.textContent = product.kind.toUpperCase();
    const title = document.createElement('h2'); title.textContent = product.title;
    const subtitle = document.createElement('p'); subtitle.textContent = product.subtitle;
    const price = document.createElement('div'); price.className = 'price'; price.textContent = money(product.amount_tiyin);
    const currency = document.createElement('small'); currency.textContent = 'UZS'; price.append(currency);
    const button = document.createElement('button'); button.className = 'button primary'; button.type = 'button'; button.textContent = 'Выбрать покупку';
    const arrow = document.createElement('span'); arrow.textContent = '→'; button.append(arrow);
    if (config.mode === 'setup') { button.disabled = true; button.textContent = 'Ожидаем данные Payme'; }
    button.addEventListener('click', () => busy(button, async () => {
      const order = await api('/api/orders', { method: 'POST', body: JSON.stringify({ product_id: product.id }) });
      location.assign(order.checkout_url);
    }));
    card.append(kind, title, subtitle, price, button); $('products').append(card);
  }
}
function setSummary(order) {
  $('order-title').textContent = order.title;
  $('order-amount').textContent = money(order.amount_tiyin);
  $('order-number').textContent = `Заказ ${order.id.slice(0, 8).toUpperCase()}`;
  document.querySelector('.amount-label').textContent = order.status === 'pending' ? 'К оплате' : 'Сумма покупки';
  document.querySelector('.summary-bottom').textContent = order.local_entitlement_active ? 'Тестовый доступ к этой покупке активен.' : order.status === 'refunded' ? 'Тестовый доступ к этой покупке отключён.' : 'Доступ появится после подтверждения платежа сервером.';
}
function renderStatus(order) {
  currentOrder = order; setSummary(order);
  $('choose-payment').hidden = true; $('result-panel').hidden = false;
  const paid = order.status === 'paid', refunded = order.status === 'refunded';
  const cancelled = order.transaction?.state === -1;
  $('result-icon').textContent = paid ? '✓' : refunded || cancelled ? '↶' : '…';
  $('result-title').textContent = paid ? 'Тестовая оплата подтверждена' : refunded ? 'Оплата отменена' : cancelled ? 'Транзакция отменена' : 'Ожидаем подтверждение';
  $('result-description').textContent = paid ? 'Сервер провёл платёж и один раз выдал доступ в этом модуле.' : refunded ? 'Сервер отменил платёж. Тестовый доступ к этой покупке отключён.' : cancelled ? 'Доступ не выдан. Вы можете повторить попытку оплаты.' : 'Статус берётся из базы сервера. Возврат на эту страницу не подтверждает оплату.';
  $('result-state').textContent = stateLabels[order.status] || order.status;
  $('entitlement-state').textContent = order.local_entitlement_active ? 'Активен' : 'Не активен';
  $('retry-button').hidden = paid || refunded;
  const stages = document.querySelectorAll('.steps .step');
  stages[1].classList.remove('current'); stages[1].classList.add('done'); stages[1].querySelector('b').textContent = '✓';
  stages[2].classList.add('current');
  if (paid || refunded) { clearInterval(poll); poll = undefined; }
}
async function refresh() { renderStatus(await api(`/api/orders/${orderId}`)); }
function startPolling() {
  if (poll || currentOrder.status !== 'pending') return;
  poll = setInterval(async () => {
    if (++pollCount > 240) { clearInterval(poll); poll = undefined; return; }
    if (document.hidden) return;
    try { await refresh(); } catch { clearInterval(poll); poll = undefined; error('Не удалось обновить статус. Нажмите «Проверить статус».'); }
  }, 2500);
}
function choosePayment() {
  $('result-panel').hidden = true; $('choose-payment').hidden = false;
  const stages = document.querySelectorAll('.steps .step');
  stages[1].classList.remove('done'); stages[1].classList.add('current'); stages[1].querySelector('b').textContent = '2';
  stages[2].classList.remove('current');
}
async function checkout() {
  const response = await api(`/api/orders/${orderId}/checkout`, { method: 'POST', body: JSON.stringify({ provider: 'payme', method: 'GET' }) });
  if (response.type === 'redirect') location.assign(response.url);
  else {
    const form = document.createElement('form'); form.method = 'POST'; form.action = response.action;
    for (const [name, value] of Object.entries(response.fields)) { const input = document.createElement('input'); input.type = 'hidden'; input.name = name; input.value = value; form.append(input); }
    document.body.append(form); form.submit();
  }
}
async function main() {
  config = await api('/api/config');
  $('mode-badge').lastChild.textContent = config.checkout_ready ? 'Payme · песочница' : 'Ожидает настройки';
  $('notice').textContent = config.checkout_ready ? 'Песочница Payme: тестовые платежи. Покупки и доступ в Swipies не изменяются.' : 'Тестовая касса Payme ещё не подключена. Переход к оплате пока недоступен.';
  credentialsFromUrl(); $('loading').hidden = true;
  if (pagePath === '/') return renderCatalog();
  if (!orderId || !token) throw new Error('Неполная ссылка на заказ. Откройте ссылку целиком или создайте новую покупку на главной странице.');
  currentOrder = await api(`/api/orders/${orderId}`);
  $('checkout-view').hidden = false; setSummary(currentOrder);
  $('provider-note').textContent = 'Оплата проходит на официальной странице Payme. Данные карты вводятся там.';
  $('redirect-note').textContent = config.checkout_ready ? 'Откроется официальная тестовая платёжная страница Payme.' : 'Для перехода необходимо подключить тестовую кассу Payme.';
  $('pay-button').disabled = !config.checkout_ready;
  if (!config.checkout_ready) $('pay-button').textContent = 'Payme пока не настроен';
  $('pay-button').addEventListener('click', () => busy($('pay-button'), checkout));
  $('refresh-button').addEventListener('click', () => busy($('refresh-button'), async () => { await refresh(); startPolling(); }));
  $('retry-button').addEventListener('click', () => { clearInterval(poll); poll = undefined; choosePayment(); });
  if (pagePath.startsWith('/return/') || currentOrder.status !== 'pending' || currentOrder.transaction?.state === 1) { renderStatus(currentOrder); startPolling(); }
}
main().catch(e => { $('loading').hidden = true; error(e.message); });

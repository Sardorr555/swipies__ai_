import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.mjs';
import { testConfig, txid } from './helpers.mjs';
import { readConfig } from '../src/config.mjs';

async function start(t, overrides = {}) {
  const config = testConfig(overrides);
  const app = createApp(config);
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  if (config.mode === 'demo') config.baseUrl = baseUrl;
  t.after(() => new Promise(resolve => { app.server.close(resolve); app.server.closeAllConnections(); }));
  const request = async (path, { body, method = body === undefined ? 'GET' : 'POST', headers = {} } = {}) => {
    const res = await fetch(baseUrl + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
    return { status: res.status, headers: res.headers, body: await res.json() };
  };
  const create = async () => {
    const { body: order } = await request('/api/orders', { body: { product_id: 'demo-starter-month' } });
    const token = new URLSearchParams(new URL(order.checkout_url).hash.slice(1)).get('token');
    return { order, token, headers: { 'X-Order-Token': token } };
  };
  return { ...app, config, baseUrl, request, create, integration: { Authorization: `Bearer ${config.integrationKey}` }, basic: { Authorization: `Basic ${Buffer.from(`${config.login}:${config.testKey}`).toString('base64')}` } };
}
// Test-side simulation only. The application has no simulated payment page or buyer API.
async function simulate(f, order, action) {
  const steps = [];
  const call = async (method, params) => {
    const res = await f.request('/api/payme', { headers: f.basic, body: { id: steps.length + 1, method, params } });
    assert.equal(res.status, 200); assert.ok(res.body.result, JSON.stringify(res.body));
    steps.push({ method, ...res.body });
  };
  const active = f.repo.activeTransaction(order.id);
  const id = active?.payme_id || txid(), time = active?.payme_time || Date.now();
  if (action === 'refund') await call('CancelTransaction', { id, reason: 5 });
  else {
    await call('CheckPerformTransaction', { account: { order_id: order.id }, amount: order.amount_tiyin });
    await call('CreateTransaction', { id, time, account: { order_id: order.id }, amount: order.amount_tiyin });
    if (action === 'cancel') await call('CancelTransaction', { id, reason: 3 });
    else { await call('PerformTransaction', { id }); await call('PerformTransaction', { id }); }
  }
  await call('CheckTransaction', { id }); await call('GetStatement', { from: time, to: time });
  return { steps, order: f.orders.publicView(f.repo.order(order.id)) };
}

test('configuration rejects public demo mode, insecure sandbox and simulator keys in sandbox', () => {
  const base = { INTEGRATION_API_KEY: 'i'.repeat(40), PAYME_TEST_KEY: 'local-simulator-' + 's'.repeat(40) };
  assert.equal(readConfig(base).mode, 'demo');
  assert.throws(() => readConfig({ ...base, HOST: '0.0.0.0' }), /loopback/);
  assert.throws(() => readConfig({ ...base, PAYME_MODE: 'live' }), /must be demo, setup or sandbox/);
  assert.throws(() => readConfig({ ...base, PAYME_MODE: 'sandbox' }), /HTTPS/);
  assert.throws(() => readConfig({ ...base, PAYME_MODE: 'sandbox', APP_BASE_URL: 'https://merchant.test', PAYME_MERCHANT_ID: 'a'.repeat(24) }), /real PAYME/);
  const realFormat = { ...base, PAYME_MODE: 'sandbox', APP_BASE_URL: 'https://merchant.test', PAYME_MERCHANT_ID: 'a'.repeat(24), PAYME_TEST_KEY: 's'.repeat(36) };
  assert.equal(readConfig(realFormat).checkoutOrigin, 'https://test.paycom.uz');
});
test('serves UI and health, advertises only Payme, never exposes private configuration', async t => {
  const f = await start(t);
  const ui = await fetch(f.baseUrl);
  assert.equal(ui.status, 200); assert.match(await ui.text(), /payments lab/);
  assert.match(ui.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal((await f.request('/health')).body.status, 'ok');
  const info = (await f.request('/api/config')).body;
  assert.deepEqual(info.providers.filter(p => p.enabled).map(p => p.id), ['payme']);
  assert.equal(JSON.stringify(info).includes(f.config.testKey), false);
  for (const path of ['/.env', '/data/payments.sqlite', '/src/config.mjs']) assert.equal((await f.request(path)).status, 404);
});
test('public creation fixes prices on the server and checks origin', async t => {
  const f = await start(t);
  assert.equal((await f.request('/api/orders', { body: { product_id: 'demo-starter-month', amount_tiyin: 1 } })).status, 400);
  assert.equal((await f.request('/api/orders', { body: { product_id: 'missing' } })).status, 400);
  assert.equal((await f.request('/api/orders', { body: { product_id: 'demo-starter-month' }, headers: { Origin: 'https://other.test' } })).status, 403);
  assert.equal((await f.create()).order.amount_tiyin, 4_900_000);
});
test('order access is capability-protected and a forged return URL never marks it paid', async t => {
  const f = await start(t); const { order, headers } = await f.create();
  assert.equal((await f.request(`/api/orders/${order.id}`)).status, 404);
  assert.equal((await f.request(`/api/orders/${order.id}`, { headers: { 'X-Order-Token': 'wrong' } })).status, 404);
  assert.equal((await fetch(`${f.baseUrl}/return/${order.id}?status=paid&state=2`)).status, 200);
  const read = (await f.request(`/api/orders/${order.id}`, { headers })).body;
  assert.equal(read.status, 'pending'); assert.equal(read.local_entitlement_active, false);
  assert.equal('customer_id' in read, false); assert.equal('token' in read, false);
  assert.equal((await f.request(`/api/orders/${order.id}/checkout`, { headers, body: { provider: 'click' } })).status, 422);
  const checkout = (await f.request(`/api/orders/${order.id}/checkout`, { headers, body: { provider: 'payme' } })).body;
  assert.equal((await f.request(`/api/orders/${order.id}/checkout`, { headers, body: { provider: 'payme' } })).status, 503);
  assert.equal(checkout.url, undefined);
  assert.equal((await f.request('/api/config')).body.checkout_ready, false);
  assert.equal((await f.request(`/demo/payme/${order.id}`)).status, 404);
  assert.equal((await f.request(`/api/orders/${order.id}/demo`, { headers, body: { action: 'pay' } })).status, 404);
});
test('test-side RPC simulation exercises payment, retries, and cancellation without a fake Payme page', async t => {
  const f = await start(t); const { order, headers } = await f.create();
  const result = await simulate(f, order, 'pay');
  assert.equal(result.order.status, 'paid');
  assert.equal(result.order.local_entitlement_active, true);
  assert.deepEqual(result.steps.map(s => s.method), ['CheckPerformTransaction', 'CreateTransaction', 'PerformTransaction', 'PerformTransaction', 'CheckTransaction', 'GetStatement']);
  assert.equal(f.repo.events(0, 100).length, 1);
  const refund = await simulate(f, order, 'refund');
  assert.equal(refund.order.status, 'refunded'); assert.equal(refund.order.local_entitlement_active, false);
  assert.equal(f.repo.events(0, 100).length, 2);
});
test('local cancellation before payment allows a successful retry', async t => {
  const f = await start(t); const { order, headers } = await f.create();
  const cancel = await simulate(f, order, 'cancel');
  assert.equal(cancel.order.transaction.state, -1); assert.equal(cancel.order.local_entitlement_active, false);
  const retry = await simulate(f, order, 'pay');
  assert.equal(retry.order.status, 'paid');
});
test('Payme RPC uses HTTP 200 for auth, method, parse and validation errors', async t => {
  const f = await start(t);
  for (const [options, expected] of [
    [{}, -32300], [{ body: '{', headers: f.basic }, -32700], [{ body: { id: 8, method: 'GetStatement', params: { from: 0, to: 1 } } }, -32504],
    [{ body: { id: 8, method: 'NotFound', params: {} }, headers: f.basic }, -32601],
    [{ body: [], headers: f.basic }, -32600], [{ body: 'x'.repeat(70_000), headers: f.basic }, -32600]
  ]) {
    const res = await f.request('/api/payme', options);
    assert.equal(res.status, 200); assert.equal(res.body.error.code, expected);
  }
});
test('real HTTP endpoint processes authenticated creation, perform, and duplicate perform', async t => {
  const f = await start(t); const { order } = await f.create();
  const id = txid(); const params = { id, time: Date.now(), amount: order.amount_tiyin, account: { order_id: order.id } };
  const rpc = (method, params) => f.request('/api/payme', { headers: f.basic, body: { id: 44, method, params } });
  const create = await rpc('CreateTransaction', params); assert.equal(create.body.id, 44); assert.equal(create.body.result.state, 1);
  const paid = await rpc('PerformTransaction', { id }); assert.equal(paid.body.result.state, 2);
  assert.deepEqual((await rpc('PerformTransaction', { id })).body, paid.body);
  assert.equal(f.repo.events(0, 100).length, 1);
});
test('concurrent attempts reserve an order once and issue one entitlement/event', async t => {
  const f = await start(t); const { order } = await f.create();
  const ids = [txid(), txid()];
  const results = await Promise.all(ids.map(id => f.request('/api/payme', { headers: f.basic, body: { id: 1, method: 'CreateTransaction', params: { id, time: Date.now(), amount: order.amount_tiyin, account: { order_id: order.id } } } })));
  assert.equal(results.filter(r => r.body.result).length, 1); assert.equal(results.filter(r => r.body.error?.code === -31008).length, 1);
  const id = ids[results.findIndex(r => r.body.result)];
  const performs = await Promise.all(Array.from({ length: 5 }, () => f.request('/api/payme', { headers: f.basic, body: { id: 2, method: 'PerformTransaction', params: { id } } })));
  assert.equal(performs.every(r => r.body.result.state === 2), true); assert.equal(f.repo.events(0, 100).length, 1);
});
test('integration API requires bearer auth, idempotently creates orders and exports cursor events', async t => {
  const f = await start(t); const body = { external_order_id: 'swipies-001', customer_id: 'user-1', product_id: 'license-1', title: 'Test license', amount_tiyin: 125_000 };
  assert.equal((await f.request('/api/integration/orders', { body })).status, 401);
  const first = await f.request('/api/integration/orders', { body, headers: f.integration });
  const retry = await f.request('/api/integration/orders', { body, headers: f.integration });
  assert.deepEqual(first.body, retry.body);
  assert.equal((await f.request('/api/integration/orders', { body: { ...body, amount_tiyin: 1 }, headers: f.integration })).status, 409);
  await simulate(f, first.body, 'pay');
  const batch = (await f.request('/api/integration/events?after=0', { headers: f.integration })).body;
  assert.equal(batch.events[0].external_order_id, body.external_order_id); assert.equal(batch.events[0].customer_id, body.customer_id);
  assert.equal(batch.events[0].type, 'payment.paid');
  assert.equal((await f.request(`/api/integration/events?after=${batch.next_cursor}`, { headers: f.integration })).body.events.length, 0);
  assert.equal((await f.request('/api/integration/events?after=abc', { headers: f.integration })).status, 400);
});
test('sandbox checkout builds correct GET and POST receipts; simulator is disabled', async t => {
  const f = await start(t, { mode: 'sandbox', baseUrl: 'https://merchant.test', testKey: 't'.repeat(36) });
  const { order, headers } = await f.create();
  const get = (await f.request(`/api/orders/${order.id}/checkout`, { headers, body: { provider: 'payme', method: 'GET' } })).body;
  assert.equal(new URL(get.url).origin, 'https://test.paycom.uz');
  const decoded = Buffer.from(new URL(get.url).pathname.slice(1), 'base64').toString('utf8');
  assert.ok(decoded.includes(`m=${f.config.merchantId};ac.order_id=${order.id};a=4900000;`));
  assert.ok(decoded.includes(`c=https://merchant.test/return/${order.id}#token=`));
  assert.equal(decoded.includes(f.config.testKey), false);
  const post = (await f.request(`/api/orders/${order.id}/checkout`, { headers, body: { provider: 'payme', method: 'POST' } })).body;
  assert.equal(post.action, 'https://test.paycom.uz'); assert.equal(post.fields['account[order_id]'], order.id); assert.equal(post.fields.amount, '4900000');
  assert.equal((await f.request(`/api/orders/${order.id}/demo`, { headers, body: { action: 'pay' } })).status, 404);
  assert.equal((await f.request(`/demo/payme/${order.id}`)).status, 404);
});
test('setup configuration accepts a public mounted endpoint without inventing Payme keys', () => {
  const c = readConfig({ PAYME_MODE: 'setup', APP_BASE_URL: 'https://api.swipies.app/payments/payme/', INTEGRATION_API_KEY: 'i'.repeat(40) });
  assert.equal(c.baseUrl, 'https://api.swipies.app/payments/payme');
  assert.equal(c.basePath, '/payments/payme'); assert.equal(c.testKey, ''); assert.equal(c.merchantId, '');
  assert.throws(() => readConfig({ PAYME_MODE: 'setup', APP_BASE_URL: 'http://merchant.test', INTEGRATION_API_KEY: 'i'.repeat(40) }), /HTTPS/);
});
test('setup mode rejects empty-password and supplied-password RPC auth and cannot create orders', async t => {
  const f = await start(t, { mode: 'setup', baseUrl: 'https://merchant.test', testKey: '' });
  for (const password of ['', 'any-key']) {
    const res = await f.request('/api/payme', { headers: { Authorization: `Basic ${Buffer.from('Paycom:' + password).toString('base64')}` }, body: { id: 1, method: 'GetStatement', params: { from: 0, to: 1 } } });
    assert.equal(res.status, 200); assert.equal(res.body.error.code, -32504);
  }
  assert.equal((await f.request('/api/orders', { body: { product_id: 'demo-starter-month' } })).status, 503);
  assert.equal((await f.request('/api/integration/orders', { headers: f.integration, body: {} })).status, 503);
  assert.equal((await f.request('/health')).body.checkout_ready, false);
  assert.deepEqual(f.repo.events(0, 100), []);
});
test('mounted UI loads its own assets and keeps a direct Merchant API alias', async t => {
  const f = await start(t, { mode: 'setup', baseUrl: 'https://merchant.test/payments/payme', basePath: '/payments/payme', testKey: '' });
  const response = await fetch(f.baseUrl + '/payments/payme/');
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.ok(html.includes('src="/payments/payme/app.js"')); assert.ok(html.includes('href="/payments/payme/style.css"'));
  assert.equal((await fetch(f.baseUrl + '/payments/payme/app.js')).status, 200);
  assert.equal((await f.request('/payments/payme/api/config')).body.checkout_ready, false);
  assert.equal((await f.request('/api/config')).status, 404);
  for (const path of ['/api/payme', '/api/payme/', '/payments/payme/api/payme']) {
    const r = await f.request(path, { body: { id: 1, method: 'GetStatement', params: { from: 0, to: 1 } } });
    assert.equal(r.status, 200); assert.equal(r.body.error.code, -32504);
  }
});
test('mounted sandbox orders preserve the prefix in checkout and official return URLs', async t => {
  const f = await start(t, { mode: 'sandbox', baseUrl: 'https://merchant.test/payments/payme', basePath: '/payments/payme', testKey: 't'.repeat(36) });
  const creation = await f.request('/payments/payme/api/orders', { headers: { Origin: 'https://merchant.test' }, body: { product_id: 'demo-starter-month' } });
  assert.equal(creation.status, 201);
  assert.ok(creation.body.checkout_url.startsWith('https://merchant.test/payments/payme/checkout/'));
  const token = new URLSearchParams(new URL(creation.body.checkout_url).hash.slice(1)).get('token');
  const result = await f.request(`/payments/payme/api/orders/${creation.body.id}/checkout`, { headers: { 'X-Order-Token': token, Origin: 'https://merchant.test' }, body: { provider: 'payme', method: 'GET' } });
  assert.equal(result.status, 200);
  assert.equal(new URL(result.body.url).origin, 'https://test.paycom.uz');
  const decoded = Buffer.from(new URL(result.body.url).pathname.slice(1), 'base64').toString('utf8');
  assert.ok(decoded.includes(`c=https://merchant.test/payments/payme/return/${creation.body.id}`));
});

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { loadConfig } from '../src/config.mjs';

const config = loadConfig();
if (config.mode !== 'demo') throw new Error('Local verification is allowed only in demo mode. It never calls Payme.');
let rpcId = 0;
const basic = `Basic ${Buffer.from(`${config.login}:${config.testKey}`).toString('base64')}`;
const bearer = `Bearer ${config.integrationKey}`;
async function request(path, body, authorization) {
  const response = await fetch(`${config.baseUrl}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(authorization ? { Authorization: authorization } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const result = await response.json();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${result.error}`);
  return result;
}
async function rpc(method, params) {
  const result = await request('/api/payme', { id: ++rpcId, method, params }, basic);
  if (result.error) throw new Error(`${method}: ${result.error.code}`);
  console.log(`PASS ${method}`);
  return result.result;
}
console.log('LOCAL BACKEND VERIFICATION ONLY. No payment page, no Payme requests, no money.');
const order = await request('/api/integration/orders', { external_order_id: `local-verification-${randomBytes(8).toString('hex')}`,
  customer_id: 'local-verification', product_id: 'local-test-product', title: 'Local backend verification', amount_tiyin: 100 }, bearer);
const id = randomBytes(12).toString('hex'), time = Date.now();
const params = { id, time, amount: order.amount_tiyin, account: { order_id: order.id } };
await rpc('CheckPerformTransaction', params);
await rpc('CreateTransaction', params);
const first = await rpc('PerformTransaction', { id });
assert.deepEqual(await rpc('PerformTransaction', { id }), first);
assert.equal((await request(`/api/integration/orders/${order.id}`, undefined, bearer)).local_entitlement_active, true);
await rpc('CheckTransaction', { id });
assert.equal((await rpc('GetStatement', { from: time, to: time })).transactions.some(t => t.id === id), true);
await rpc('CancelTransaction', { id, reason: 5 });
const cancelled = await request(`/api/integration/orders/${order.id}`, undefined, bearer);
assert.equal(cancelled.status, 'refunded'); assert.equal(cancelled.local_entitlement_active, false);
console.log('PASS payment confirmed once; cancellation revoked local access. Official Payme checkout was not tested.');

import { randomBytes } from 'node:crypto';
import { Repository } from '../src/repository.mjs';
import { PaymeService } from '../src/payme-service.mjs';
import { OrderService } from '../src/order-service.mjs';
export const txid = () => randomBytes(12).toString('hex');
export const testConfig = (overrides = {}) => ({
  mode: 'demo', host: '127.0.0.1', port: 4318, baseUrl: 'http://127.0.0.1:4318',
  merchantId: 'a'.repeat(24), login: 'Paycom', testKey: `local-simulator-${randomBytes(32).toString('hex')}`,
  integrationKey: randomBytes(32).toString('hex'), databasePath: ':memory:', checkoutOrigin: 'https://test.paycom.uz', ...overrides
});
export function fixture(t, path = ':memory:') {
  let now = 1_730_000_000_000;
  const config = testConfig();
  const repo = new Repository(path);
  t.after(() => repo.close());
  const payme = new PaymeService(repo, config, () => now);
  const orders = new OrderService(repo, payme, config);
  const order = orders.create({ product_id: 'demo-pro-month' });
  const params = { id: txid(), time: now, account: { order_id: order.id }, amount: order.amount_tiyin };
  const auth = `Basic ${Buffer.from(`${config.login}:${config.testKey}`).toString('base64')}`;
  const rpc = (method, args = {}, header = auth) => payme.handle({ id: 1, method, params: args }, header);
  return { config, repo, payme, orders, order, params, rpc, advance: ms => { now += ms; }, now: () => now };
}

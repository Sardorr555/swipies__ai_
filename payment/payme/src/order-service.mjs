import { randomUUID, randomBytes } from 'node:crypto';
import { HttpError } from './errors.mjs';
import { constantEqual, isObject } from './security.mjs';
import { checked } from './payme-service.mjs';

// Illustrative fixtures, NOT Swipies' actual prices or product identifiers.
export const catalog = Object.freeze([
  { id: 'demo-starter-month', title: 'Starter', subtitle: 'Демонстрационный тариф · 1 месяц', amount_tiyin: 4_900_000, kind: 'Тариф' },
  { id: 'demo-pro-month', title: 'Pro', subtitle: 'Демонстрационный тариф · 1 месяц', amount_tiyin: 14_900_000, kind: 'Тариф' },
  { id: 'demo-license', title: 'Лицензия', subtitle: 'Демонстрационная разовая покупка', amount_tiyin: 29_900_000, kind: 'Лицензия' }
]);
const requireText = (v, name, max = 200) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max || /[\u0000-\u001f]/.test(v)) throw new HttpError(400, `Invalid ${name}`);
  return v;
};

export class OrderService {
  constructor(repo, payme, config) { this.repo = repo; this.payme = payme; this.config = config; }
  create(body, integration = false) {
    if (!isObject(body)) throw new HttpError(400, 'Expected an object');
    let input;
    if (integration) {
      if (Object.keys(body).some(k => !['external_order_id', 'customer_id', 'product_id', 'title', 'amount_tiyin'].includes(k))) throw new HttpError(400, 'Unknown order field');
      const amount = body.amount_tiyin;
      if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 100_000_000_000) throw new HttpError(400, 'amount_tiyin must be a positive integer, at most 100000000000');
      input = { external_order_id: requireText(body.external_order_id, 'external_order_id'), customer_id: requireText(body.customer_id, 'customer_id'),
        product_id: requireText(body.product_id, 'product_id'), title: requireText(body.title, 'title'), amount, source: 'integration' };
    } else {
      if (Object.keys(body).length !== 1 || typeof body.product_id !== 'string') throw new HttpError(400, 'Only product_id is accepted; price is set by the server');
      const product = catalog.find(p => p.id === body.product_id);
      if (!product) throw new HttpError(400, 'Unknown product');
      input = { external_order_id: null, customer_id: 'local-demo-customer', product_id: product.id, title: product.title, amount: product.amount_tiyin, source: 'catalog' };
    }
    return this.repo.atomic(() => {
      const old = input.external_order_id ? this.repo.externalOrder(input.external_order_id) : null;
      if (old) {
        if (['customer_id', 'product_id', 'title', 'amount'].some(k => old[k] !== input[k])) throw new HttpError(409, 'external_order_id is already bound to different order details');
        return this.integrationView(old);
      }
      const order = this.repo.insertOrder({ ...input, id: randomUUID(), token: randomBytes(32).toString('base64url'), created_at: Date.now() });
      return this.integrationView(order);
    });
  }
  authorize(id, token) {
    this.payme.expire();
    const order = this.repo.order(id);
    if (!order || !constantEqual(token, order.token)) throw new HttpError(404, 'Order not found');
    return order;
  }
  publicView(o) {
    const t = this.repo.latestTransaction(o.id);
    return { id: o.id, product_id: o.product_id, title: o.title, amount_tiyin: o.amount, status: o.status,
      local_entitlement_active: this.repo.entitlement(o.id), transaction: t ? checked(t) : null, mode: this.config.mode };
  }
  integrationView(o) {
    return { ...this.publicView(o), external_order_id: o.external_order_id, customer_id: o.customer_id,
      checkout_url: `${this.config.baseUrl}/checkout/${o.id}#token=${o.token}` };
  }
  checkout(o, body) {
    if (!isObject(body)) throw new HttpError(400, 'Expected an object');
    if (body.provider !== 'payme') throw new HttpError(422, 'Only Payme is connected in this module');
    if (!['GET', 'POST'].includes(body.method || 'GET')) throw new HttpError(400, 'method must be GET or POST');
    if (o.status !== 'pending') throw new HttpError(409, 'Order cannot be paid in its current state');
    if (this.config.mode !== 'sandbox') throw new HttpError(503, 'Тестовая касса Payme ещё не настроена. Нужны Merchant ID и TEST_KEY.');
    const callback = `${this.config.baseUrl}/return/${o.id}#token=${o.token}`;
    if (body.method === 'POST') return { type: 'post', action: this.config.checkoutOrigin, fields: {
      merchant: this.config.merchantId, amount: String(o.amount), 'account[order_id]': o.id, lang: 'ru', callback
    } };
    const params = `m=${this.config.merchantId};ac.order_id=${o.id};a=${o.amount};l=ru;c=${callback}`;
    return { type: 'redirect', url: `${this.config.checkoutOrigin}/${Buffer.from(params).toString('base64')}` };
  }
}

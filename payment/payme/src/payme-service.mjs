import { randomUUID } from 'node:crypto';
import { RpcError, rpcAssert } from './errors.mjs';
import { basicAuthorized, isObject, isInteger } from './security.mjs';

export const TRANSACTION_TTL = 43_200_000;
const reasons = [1, 2, 3, 4, 5, 10];
const created = t => ({ create_time: t.create_time, transaction: t.id, state: t.state });
const performed = t => ({ perform_time: t.perform_time, transaction: t.id, state: t.state });
const cancelled = t => ({ cancel_time: t.cancel_time, transaction: t.id, state: t.state });
export const checked = t => ({ ...created(t), perform_time: t.perform_time, cancel_time: t.cancel_time, reason: t.reason });

export class PaymeService {
  constructor(repository, config, clock = Date.now) { this.repo = repository; this.config = config; this.clock = clock; }
  expire() {
    const now = this.clock();
    this.repo.atomic(() => { for (const t of this.repo.expired(now)) this.repo.cancel(t, 4, now); });
  }
  account(params) {
    rpcAssert(isObject(params.account) && typeof params.account.order_id === 'string' &&
      params.account.order_id.length <= 100 && Object.keys(params.account).length === 1, -31050, 'order_id');
    const order = this.repo.order(params.account.order_id);
    rpcAssert(order, -31050, 'order_id');
    rpcAssert(Number.isSafeInteger(params.amount) && params.amount > 0 && params.amount === order.amount, -31001);
    return order;
  }
  find(params) {
    rpcAssert(typeof params.id === 'string' && /^[a-f\d]{24}$/i.test(params.id));
    const t = this.repo.transaction(params.id);
    rpcAssert(t, -31003);
    return t;
  }
  checkPerform(params) {
    const order = this.account(params);
    rpcAssert(order.status === 'pending', -31008);
    return { allow: true };
  }
  create(params) {
    rpcAssert(typeof params.id === 'string' && /^[a-f\d]{24}$/i.test(params.id));
    rpcAssert(isInteger(params.time) && params.time > 0 && params.time <= this.clock() + 300_000);
    const order = this.account(params);
    const existing = this.repo.transaction(params.id);
    if (existing) {
      rpcAssert(existing.order_id === order.id && existing.amount === params.amount && existing.payme_time === params.time, -31008);
      rpcAssert(existing.state === 1, -31008);
      return created(existing);
    }
    rpcAssert(this.clock() - params.time < TRANSACTION_TTL && order.status === 'pending' && !this.repo.activeTransaction(order.id), -31008);
    return created(this.repo.insertTransaction({ payme_id: params.id, id: randomUUID(), order_id: order.id,
      payme_time: params.time, amount: params.amount, account_json: JSON.stringify({ order_id: order.id }), create_time: this.clock() }));
  }
  perform(params) {
    const t = this.find(params);
    if (t.state === 2) return performed(t);
    rpcAssert(t.state === 1, -31008);
    this.repo.perform(t, this.clock());
    return performed(this.repo.transaction(t.payme_id));
  }
  cancel(params) {
    const t = this.find(params);
    rpcAssert(reasons.includes(params.reason));
    if (t.state < 0) return cancelled(t);
    this.repo.cancel(t, params.reason, this.clock());
    return cancelled(this.repo.transaction(t.payme_id));
  }
  statement(params) {
    rpcAssert(isInteger(params.from) && isInteger(params.to) && params.from <= params.to);
    return { transactions: this.repo.statement(params.from, params.to).map(t => ({
      id: t.payme_id, time: t.payme_time, amount: t.amount, account: JSON.parse(t.account_json), ...checked(t)
    })) };
  }
  handle(body, authorization) {
    const id = isObject(body) && Number.isSafeInteger(body.id) ? body.id : null;
    try {
      rpcAssert(basicAuthorized(authorization, this.config), -32504);
      rpcAssert(isObject(body) && Number.isSafeInteger(body.id) && typeof body.method === 'string' && isObject(body.params));
      const methods = {
        CheckPerformTransaction: p => this.checkPerform(p), CreateTransaction: p => this.create(p),
        PerformTransaction: p => this.perform(p), CancelTransaction: p => this.cancel(p),
        CheckTransaction: p => checked(this.find(p)), GetStatement: p => this.statement(p)
      };
      rpcAssert(Object.hasOwn(methods, body.method), -32601, body.method);
      // Expiration commits independently, even if the subsequent operation is rejected.
      this.expire();
      return { id, result: this.repo.atomic(() => methods[body.method](body.params)) };
    } catch (error) {
      if (!(error instanceof RpcError)) console.error(JSON.stringify({ level: 'error', event: 'payme_failure', name: error.name }));
      return { id, error: (error instanceof RpcError ? error : new RpcError(-32400)).toJSON() };
    }
  }
}

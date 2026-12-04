import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixture, txid } from './helpers.mjs';
import { Repository } from '../src/repository.mjs';
import { TRANSACTION_TTL } from '../src/payme-service.mjs';

test('checks a server-priced order without changing it', t => {
  const f = fixture(t);
  assert.deepEqual(f.rpc('CheckPerformTransaction', f.params).result, { allow: true });
  assert.equal(f.repo.order(f.order.id).status, 'pending');
  assert.equal(f.repo.entitlement(f.order.id), false);
  assert.equal(f.repo.events(0, 100).length, 0);
});
test('rejects incorrect, fractional and missing amounts and unknown accounts', t => {
  const f = fixture(t);
  for (const amount of [1, 0, -1, '14900000', 14900000.5, null]) assert.equal(f.rpc('CheckPerformTransaction', { ...f.params, amount }).error.code, -31001);
  const error = f.rpc('CheckPerformTransaction', { ...f.params, account: { order_id: 'missing' } }).error;
  assert.equal(error.code, -31050); assert.equal(error.data, 'order_id');
  assert.ok(error.message.ru && error.message.uz && error.message.en);
  assert.equal(f.rpc('CheckPerformTransaction', { ...f.params, account: {} }).error.code, -31050);
});
test('enforces Basic authentication and validates RPC envelopes', t => {
  const f = fixture(t);
  for (const auth of ['', 'Basic !!!', `Basic ${Buffer.from('Paycom:wrong').toString('base64')}`]) assert.equal(f.rpc('CheckTransaction', {}, auth).error.code, -32504);
  assert.equal(f.rpc('NotAMethod').error.code, -32601);
  assert.equal(f.rpc('__proto__').error.code, -32601);
  const auth = `Basic ${Buffer.from(`Paycom:${f.config.testKey}`).toString('base64')}`;
  for (const body of [[], null, { id: '1', method: 'GetStatement', params: {} }, { id: 1, method: 'GetStatement', params: [] }]) assert.equal(f.payme.handle(body, auth).error.code, -32600);
});
test('repeating CreateTransaction returns stable identity and creation time', t => {
  const f = fixture(t); const first = f.rpc('CreateTransaction', f.params);
  f.advance(5000);
  assert.deepEqual(f.rpc('CreateTransaction', f.params), first);
  assert.equal(f.repo.statement(0, f.now()).length, 1);
  assert.equal(f.rpc('CreateTransaction', { ...f.params, id: txid() }).error.code, -31008);
  assert.equal(f.rpc('CreateTransaction', { ...f.params, time: f.params.time + 1 }).error.code, -31008);
  assert.equal(f.rpc('CreateTransaction', { ...f.params, amount: 1 }).error.code, -31001);
});
test('performs atomically, grants once and returns the original result on retry', t => {
  const f = fixture(t); f.rpc('CreateTransaction', f.params);
  const first = f.rpc('PerformTransaction', { id: f.params.id });
  assert.equal(first.result.state, 2);
  f.advance(1000);
  assert.deepEqual(f.rpc('PerformTransaction', { id: f.params.id }), first);
  assert.equal(f.repo.order(f.order.id).status, 'paid');
  assert.equal(f.repo.entitlement(f.order.id), true);
  assert.deepEqual(f.repo.events(0, 100).map(e => e.type), ['payment.paid']);
  assert.equal(f.rpc('CreateTransaction', f.params).error.code, -31008);
  assert.equal(f.rpc('CreateTransaction', { ...f.params, id: txid() }).error.code, -31008);
  assert.equal(f.rpc('CheckPerformTransaction', f.params).error.code, -31008);
});
test('cancels an unpaid transaction idempotently and rejects subsequent perform', t => {
  const f = fixture(t); f.rpc('CreateTransaction', f.params);
  const first = f.rpc('CancelTransaction', { id: f.params.id, reason: 3 });
  assert.equal(first.result.state, -1); f.advance(1000);
  assert.deepEqual(f.rpc('CancelTransaction', { id: f.params.id, reason: 5 }), first);
  assert.equal(f.rpc('PerformTransaction', { id: f.params.id }).error.code, -31008);
  assert.equal(f.repo.entitlement(f.order.id), false);
  assert.equal(f.repo.events(0, 100).length, 1);
  assert.equal(f.rpc('CreateTransaction', { ...f.params, id: txid(), time: f.now() }).result.state, 1);
});
test('cancels a paid transaction, revokes local access, does not duplicate events', t => {
  const f = fixture(t); f.rpc('CreateTransaction', f.params); f.rpc('PerformTransaction', { id: f.params.id });
  const first = f.rpc('CancelTransaction', { id: f.params.id, reason: 5 });
  assert.equal(first.result.state, -2);
  assert.equal(f.repo.order(f.order.id).status, 'refunded'); assert.equal(f.repo.entitlement(f.order.id), false);
  assert.deepEqual(f.rpc('CancelTransaction', { id: f.params.id, reason: 5 }), first);
  assert.equal(f.rpc('PerformTransaction', { id: f.params.id }).error.code, -31008);
  assert.deepEqual(f.repo.events(0, 100).map(e => e.type), ['payment.paid', 'payment.cancelled']);
});
test('an old cancellation retry cannot undo a new successful payment', t => {
  const f = fixture(t); f.rpc('CreateTransaction', f.params); f.rpc('CancelTransaction', { id: f.params.id, reason: 3 });
  const newer = { ...f.params, id: txid() };
  f.rpc('CreateTransaction', newer); f.rpc('PerformTransaction', { id: newer.id });
  f.rpc('CancelTransaction', { id: f.params.id, reason: 3 });
  assert.equal(f.repo.order(f.order.id).status, 'paid'); assert.equal(f.repo.entitlement(f.order.id), true);
});
test('12-hour expiration commits before a rejected perform and releases the order', t => {
  const f = fixture(t); f.rpc('CreateTransaction', f.params); f.advance(TRANSACTION_TTL);
  assert.equal(f.rpc('PerformTransaction', { id: f.params.id }).error.code, -31008);
  const state = f.rpc('CheckTransaction', { id: f.params.id }).result;
  assert.equal(state.state, -1); assert.equal(state.reason, 4); assert.equal(state.cancel_time, f.now());
  assert.equal(f.rpc('CreateTransaction', f.params).error.code, -31008);
  assert.equal(f.rpc('CreateTransaction', { ...f.params, id: txid(), time: f.now() }).result.state, 1);
});
test('completed payments never expire and perform retries remain stable', t => {
  const f = fixture(t); f.rpc('CreateTransaction', f.params);
  const first = f.rpc('PerformTransaction', { id: f.params.id });
  f.advance(TRANSACTION_TTL * 2);
  assert.deepEqual(f.rpc('PerformTransaction', { id: f.params.id }), first);
});
test('statements use inclusive Payme creation time, sort ascending and include cancellations', t => {
  const f = fixture(t); f.rpc('CreateTransaction', f.params); f.rpc('CancelTransaction', { id: f.params.id, reason: 3 });
  f.advance(5000); const newer = { ...f.params, id: txid(), time: f.now() }; f.rpc('CreateTransaction', newer);
  const items = f.rpc('GetStatement', { from: f.params.time, to: newer.time }).result.transactions;
  assert.deepEqual(items.map(i => i.time), [f.params.time, newer.time]);
  assert.deepEqual(items.map(i => i.state), [-1, 1]);
  assert.deepEqual(items[0].account, { order_id: f.order.id });
  assert.equal(f.rpc('GetStatement', { from: f.params.time, to: f.params.time }).result.transactions.length, 1);
  assert.deepEqual(f.rpc('GetStatement', { from: 0, to: 1 }).result.transactions, []);
  assert.equal(f.rpc('GetStatement', { from: 2, to: 1 }).error.code, -32600);
});
test('unknown transaction IDs and invalid cancellation reasons do not mutate state', t => {
  const f = fixture(t);
  for (const method of ['PerformTransaction', 'CancelTransaction', 'CheckTransaction']) assert.equal(f.rpc(method, { id: txid(), reason: 5 }).error.code, -31003);
  f.rpc('CreateTransaction', f.params);
  assert.equal(f.rpc('CancelTransaction', { id: f.params.id, reason: 99 }).error.code, -32600);
  assert.equal(f.rpc('CheckTransaction', { id: f.params.id }).result.state, 1);
});
test('a database failure rolls back payment, access and event together', t => {
  const f = fixture(t); f.rpc('CreateTransaction', f.params);
  f.repo.db.exec("CREATE TRIGGER fail_access BEFORE INSERT ON entitlements BEGIN SELECT RAISE(ABORT, 'test rollback'); END");
  assert.equal(f.rpc('PerformTransaction', { id: f.params.id }).error.code, -32400);
  assert.equal(f.repo.order(f.order.id).status, 'pending'); assert.equal(f.repo.transaction(f.params.id).state, 1);
  assert.equal(f.repo.entitlement(f.order.id), false); assert.deepEqual(f.repo.events(0, 100), []);
});
test('orders, transactions, access and event cursor survive database restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'payme-persistence-'));
  let cleanup;
  try {
    const f = fixture({ after: fn => { cleanup = fn; } }, join(dir, 'payments.sqlite'));
    f.rpc('CreateTransaction', f.params); const paid = f.rpc('PerformTransaction', { id: f.params.id }); cleanup(); cleanup = null;
    const reopened = new Repository(join(dir, 'payments.sqlite'));
    try {
      assert.equal(reopened.order(f.order.id).status, 'paid'); assert.equal(reopened.entitlement(f.order.id), true);
      assert.equal(reopened.transaction(f.params.id).perform_time, paid.result.perform_time);
      assert.equal(reopened.events(0, 100)[0].type, 'payment.paid'); assert.deepEqual(reopened.events(1, 100), []);
    } finally { reopened.close(); }
  } finally { cleanup?.(); rmSync(dir, { recursive: true, force: true }); }
});
test('environment binding prevents simulator data or another merchant from entering sandbox', () => {
  const repo = new Repository(':memory:');
  try {
    repo.bindEnvironment('demo'); repo.bindEnvironment('demo');
    assert.throws(() => repo.bindEnvironment('sandbox:merchant-a'), /different payment environment/);
  } finally { repo.close(); }
  const sandbox = new Repository(':memory:');
  try {
    sandbox.bindEnvironment('sandbox:merchant-a');
    assert.throws(() => sandbox.bindEnvironment('sandbox:merchant-b'), /different payment environment/);
  } finally { sandbox.close(); }
});

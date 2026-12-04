import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export class Repository {
  constructor(path) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS module_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY, token TEXT NOT NULL, external_order_id TEXT UNIQUE,
        customer_id TEXT NOT NULL, product_id TEXT NOT NULL, title TEXT NOT NULL,
        amount INTEGER NOT NULL CHECK (amount > 0), status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL, source TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS transactions (
        payme_id TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, order_id TEXT NOT NULL REFERENCES orders(id),
        payme_time INTEGER NOT NULL, amount INTEGER NOT NULL, account_json TEXT NOT NULL,
        create_time INTEGER NOT NULL, perform_time INTEGER NOT NULL DEFAULT 0,
        cancel_time INTEGER NOT NULL DEFAULT 0, state INTEGER NOT NULL CHECK (state IN (1,2,-1,-2)), reason INTEGER
      );
      CREATE UNIQUE INDEX IF NOT EXISTS one_open_payment ON transactions(order_id) WHERE state IN (1,2);
      CREATE INDEX IF NOT EXISTS statement_time ON transactions(payme_time);
      CREATE TABLE IF NOT EXISTS entitlements (
        order_id TEXT PRIMARY KEY REFERENCES orders(id), active INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, order_id TEXT NOT NULL REFERENCES orders(id),
        transaction_id TEXT NOT NULL, created_at INTEGER NOT NULL, payload_json TEXT NOT NULL,
        UNIQUE(type, transaction_id)
      );
    `);
  }
  bindEnvironment(namespace) {
    this.atomic(() => {
      const old = this.db.prepare("SELECT value FROM module_metadata WHERE key = 'environment'").get();
      if (old && old.value !== namespace) throw new Error('This database belongs to a different payment environment or merchant. Use a separate DATABASE_PATH.');
      if (!old) {
        if (this.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n > 0) throw new Error('Existing database has no environment binding. Use a new DATABASE_PATH.');
        this.db.prepare("INSERT INTO module_metadata(key,value) VALUES('environment',?)").run(namespace);
      }
    });
  }
  atomic(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const value = fn(); this.db.exec('COMMIT'); return value; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  order(id) { return this.db.prepare('SELECT * FROM orders WHERE id = ?').get(id); }
  externalOrder(id) { return this.db.prepare('SELECT * FROM orders WHERE external_order_id = ?').get(id); }
  insertOrder(o) {
    this.db.prepare(`INSERT INTO orders(id,token,external_order_id,customer_id,product_id,title,amount,created_at,source)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(o.id, o.token, o.external_order_id, o.customer_id, o.product_id, o.title, o.amount, o.created_at, o.source);
    return this.order(o.id);
  }
  status(id, status) { this.db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, id); }
  transaction(id) { return this.db.prepare('SELECT * FROM transactions WHERE payme_id = ?').get(id); }
  activeTransaction(orderId) { return this.db.prepare('SELECT * FROM transactions WHERE order_id = ? AND state IN (1,2)').get(orderId); }
  latestTransaction(orderId) { return this.db.prepare('SELECT * FROM transactions WHERE order_id = ? ORDER BY create_time DESC, rowid DESC LIMIT 1').get(orderId); }
  insertTransaction(t) {
    this.db.prepare(`INSERT INTO transactions(payme_id,id,order_id,payme_time,amount,account_json,create_time,state)
      VALUES(?,?,?,?,?,?,?,1)`).run(t.payme_id, t.id, t.order_id, t.payme_time, t.amount, t.account_json, t.create_time);
    return this.transaction(t.payme_id);
  }
  perform(t, now) {
    this.db.prepare('UPDATE transactions SET state = 2, perform_time = ? WHERE payme_id = ?').run(now, t.payme_id);
    this.status(t.order_id, 'paid');
    this.db.prepare(`INSERT INTO entitlements(order_id,active,updated_at) VALUES(?,1,?)
      ON CONFLICT(order_id) DO UPDATE SET active = 1, updated_at = excluded.updated_at`).run(t.order_id, now);
    this.event('payment.paid', this.transaction(t.payme_id), now);
  }
  cancel(t, reason, now) {
    const state = t.state === 2 ? -2 : -1;
    this.db.prepare('UPDATE transactions SET state = ?, reason = ?, cancel_time = ? WHERE payme_id = ?').run(state, reason, now, t.payme_id);
    this.status(t.order_id, state === -2 ? 'refunded' : 'pending');
    if (state === -2) this.db.prepare('UPDATE entitlements SET active = 0, updated_at = ? WHERE order_id = ?').run(now, t.order_id);
    this.event('payment.cancelled', this.transaction(t.payme_id), now);
  }
  event(type, t, now) {
    const o = this.order(t.order_id);
    const payload = { order_id: o.id, external_order_id: o.external_order_id, customer_id: o.customer_id,
      product_id: o.product_id, amount_tiyin: o.amount, payme_id: t.payme_id, transaction_id: t.id, state: t.state, reason: t.reason };
    this.db.prepare('INSERT INTO events(type,order_id,transaction_id,created_at,payload_json) VALUES(?,?,?,?,?)')
      .run(type, o.id, t.id, now, JSON.stringify(payload));
  }
  entitlement(id) { return Boolean(this.db.prepare('SELECT active FROM entitlements WHERE order_id = ?').get(id)?.active); }
  statement(from, to) { return this.db.prepare('SELECT * FROM transactions WHERE payme_time >= ? AND payme_time <= ? ORDER BY payme_time, payme_id').all(from, to); }
  expired(now) { return this.db.prepare('SELECT * FROM transactions WHERE state = 1 AND payme_time <= ?').all(now - 43_200_000); }
  events(after, limit) { return this.db.prepare('SELECT * FROM events WHERE id > ? ORDER BY id LIMIT ?').all(after, limit).map(e => ({
    id: e.id, type: e.type, created_at: e.created_at, ...JSON.parse(e.payload_json)
  })); }
  close() { this.db.close(); }
}

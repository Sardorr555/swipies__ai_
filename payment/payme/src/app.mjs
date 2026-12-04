import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { Repository } from './repository.mjs';
import { PaymeService } from './payme-service.mjs';
import { OrderService, catalog } from './order-service.mjs';
import { HttpError, RpcError } from './errors.mjs';
import { constantEqual } from './security.mjs';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']]
].map(([path, [file, type]]) => [path, { type, data: readFileSync(new URL(`../public/${file}`, import.meta.url)) }]));

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= 65536) chunks.push(chunk);
  }
  if (size > 65536) throw new HttpError(413, 'Request body too large');
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new RpcError(-32700); }
}
function send(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}
function headers(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self' https://test.paycom.uz; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
}
export function createApp(config, { repository, clock } = {}) {
  const repo = repository || new Repository(config.databasePath);
  try { repo.bindEnvironment(config.mode === 'sandbox' ? `sandbox:${config.merchantId}` : config.mode); }
  catch (error) { if (!repository) repo.close(); throw error; }
  const payme = new PaymeService(repo, config, clock);
  const orders = new OrderService(repo, payme, config);
  const rates = new Map();
  const integrationAuth = req => {
    if (!constantEqual(req.headers.authorization, `Bearer ${config.integrationKey}`)) throw new HttpError(401, 'Unauthorized');
  };
  const sameOrigin = req => {
    if (req.headers.origin && req.headers.origin !== new URL(config.baseUrl).origin) throw new HttpError(403, 'Origin not allowed');
  };
  const limitPublicCreation = req => {
    const ip = req.socket.remoteAddress;
    const now = Date.now();
    const entry = rates.get(ip);
    if (!entry || entry.until <= now) rates.set(ip, { count: 1, until: now + 60_000 });
    else if (++entry.count > 30) throw new HttpError(429, 'Too many requests. Retry in a minute.');
    if (rates.size > 2000) for (const [key, value] of rates) if (value.until <= now) rates.delete(key);
  };
  const server = createServer(async (req, res) => {
    headers(res);
    try {
      const url = new URL(req.url, config.baseUrl);
      const prefix = config.basePath || '';
      const mounted = prefix && (url.pathname === prefix || url.pathname.startsWith(prefix + '/'));
      if (prefix && !mounted && !['/api/payme', '/api/payme/', '/health'].includes(url.pathname)) throw new HttpError(404, 'Not found');
      const path = (mounted ? url.pathname.slice(prefix.length) : url.pathname).replace(/\/$/, '') || '/';
      if (path === '/api/payme') {
        if (req.method !== 'POST') return send(res, 200, { id: null, error: new RpcError(-32300).toJSON() });
        try { return send(res, 200, payme.handle(await readJson(req), req.headers.authorization)); }
        catch (error) {
          return send(res, 200, { id: null, error: new RpcError(error instanceof RpcError ? error.code : -32600).toJSON() });
        }
      }
      if (req.method === 'GET' && path === '/health') {
        repo.db.prepare('SELECT 1').get();
        return send(res, 200, { status: 'ok', mode: config.mode, checkout_ready: config.mode === 'sandbox' });
      }
      if (req.method === 'GET' && path === '/api/config') return send(res, 200, { mode: config.mode, checkout_ready: config.mode === 'sandbox', catalog,
        providers: [{ id: 'payme', name: 'Payme', enabled: true }, { id: 'click', name: 'Click', enabled: false }, { id: 'atmos', name: 'Atmos', enabled: false }] });
      if (path.startsWith('/api/integration/')) {
        integrationAuth(req);
        if (req.method === 'POST' && path === '/api/integration/orders') {
          if (config.mode === 'setup') throw new HttpError(503, 'Payme cash register is not configured');
          return send(res, 200, orders.create(await readJson(req), true));
        }
        if (req.method === 'GET' && path === '/api/integration/events') {
          const after = url.searchParams.get('after') || '0';
          if (!/^\d{1,15}$/.test(after) || !Number.isSafeInteger(Number(after))) throw new HttpError(400, 'Invalid after cursor');
          payme.expire();
          const events = repo.events(Number(after), 100);
          return send(res, 200, { events, next_cursor: events.at(-1)?.id ?? Number(after), has_more: events.length === 100 });
        }
        const match = path.match(/^\/api\/integration\/orders\/([a-f\d-]{36})$/);
        if (req.method === 'GET' && match) {
          payme.expire();
          const order = repo.order(match[1]);
          if (!order) throw new HttpError(404, 'Order not found');
          return send(res, 200, orders.integrationView(order));
        }
        throw new HttpError(404, 'Not found');
      }
      if (req.method === 'POST' && path === '/api/orders') {
        sameOrigin(req); limitPublicCreation(req);
        if (config.mode === 'setup') throw new HttpError(503, 'Payme cash register is not configured');
        return send(res, 201, orders.create(await readJson(req)));
      }
      const match = path.match(/^\/api\/orders\/([a-f\d-]{36})(?:\/(checkout))?$/);
      if (match) {
        const order = orders.authorize(match[1], req.headers['x-order-token']);
        if (req.method === 'GET' && !match[2]) return send(res, 200, orders.publicView(order));
        if (req.method === 'POST') {
          sameOrigin(req);
          const body = await readJson(req);
          if (match[2] === 'checkout') return send(res, 200, orders.checkout(order, body));
        }
        throw new HttpError(405, 'Method not allowed');
      }
      const page = /^\/(checkout|return)\/[a-f\d-]{36}$/.test(path);
      const asset = assets.get(page ? '/' : path);
      if ((req.method === 'GET' || req.method === 'HEAD') && asset) {
        res.writeHead(200, { 'Content-Type': asset.type });
        const data = asset.type.startsWith('text/html') && prefix ? asset.data.toString('utf8').replaceAll('href="/', `href="${prefix}/`).replaceAll('src="/', `src="${prefix}/`) : asset.data;
        return res.end(req.method === 'HEAD' ? undefined : data);
      }
      throw new HttpError(404, 'Not found');
    } catch (error) {
      const status = error instanceof HttpError ? error.status : error instanceof RpcError ? 400 : 500;
      if (status === 500) console.error(JSON.stringify({ level: 'error', event: 'request_failure', name: error.name }));
      if (!res.headersSent && !res.destroyed) send(res, status, { error: status === 500 ? 'Internal error' : error.message });
    }
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  server.keepAliveTimeout = 600_000;
  const timer = setInterval(() => {
    try { payme.expire(); } catch (error) { console.error(JSON.stringify({ level: 'error', event: 'expiration_failure', name: error.name })); }
  }, 60_000).unref();
  server.on('close', () => { clearInterval(timer); if (!repository) repo.close(); });
  return { server, repo, payme, orders };
}

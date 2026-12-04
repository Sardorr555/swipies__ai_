import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { resolve } from 'node:path';

export function readConfig(env = process.env) {
  const mode = env.PAYME_MODE || 'demo';
  if (!['demo', 'setup', 'sandbox'].includes(mode)) throw new Error('PAYME_MODE must be demo, setup or sandbox. Live payments are deliberately not enabled.');
  const host = env.HOST || '127.0.0.1';
  const port = Number(env.PORT || 4318);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  const base = new URL(env.APP_BASE_URL || `http://127.0.0.1:${port}`);
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash || !/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]*$/.test(base.pathname)) {
    throw new Error('APP_BASE_URL must be an HTTP(S) URL with a simple optional path, without credentials, query or fragment.');
  }
  if (mode === 'demo' && (!['127.0.0.1', '::1', 'localhost'].includes(host) || !['127.0.0.1', '[::1]', 'localhost'].includes(base.hostname))) {
    throw new Error('Local backend testing can only bind to loopback and use a loopback APP_BASE_URL.');
  }
  if (mode !== 'demo' && base.protocol !== 'https:') throw new Error('Setup and sandbox need a public HTTPS APP_BASE_URL reachable by Payme.');
  const merchantId = env.PAYME_MERCHANT_ID || '';
  const login = env.PAYME_LOGIN || 'Paycom';
  const testKey = env.PAYME_TEST_KEY || '';
  const integrationKey = env.INTEGRATION_API_KEY || '';
  if (mode === 'sandbox' && (!/^[a-f\d]{24}$/i.test(merchantId) || testKey.length < 16 || testKey.startsWith('local-simulator-') || !login || login.includes(':'))) {
    throw new Error('Set real PAYME_MERCHANT_ID, PAYME_LOGIN and PAYME_TEST_KEY from your Payme test cash register.');
  }
  if (mode === 'demo' && testKey.length < 32) throw new Error('Generate a private local simulator key with npm run setup.');
  if (integrationKey.length < 32) throw new Error('INTEGRATION_API_KEY must contain at least 32 characters. Run npm run setup.');
  const basePath = base.pathname.replace(/\/$/, '');
  return Object.freeze({ mode, host, port, baseUrl: base.origin + basePath, basePath, merchantId, login, testKey, integrationKey,
    databasePath: resolve(env.DATABASE_PATH || `./data/${mode}.sqlite`), checkoutOrigin: 'https://test.paycom.uz' });
}

export function loadConfig() {
  if (existsSync('.env')) loadEnvFile('.env');
  return readConfig();
}

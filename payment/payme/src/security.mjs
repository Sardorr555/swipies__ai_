import { createHash, timingSafeEqual } from 'node:crypto';
export function constantEqual(a, b) {
  return typeof a === 'string' && typeof b === 'string' && timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
}
export function basicAuthorized(header, config) {
  if (!config.testKey || config.mode === 'setup') return false;
  if (typeof header !== 'string' || !/^Basic /i.test(header)) return false;
  const encoded = header.slice(6);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return false;
  const value = Buffer.from(encoded, 'base64').toString('utf8');
  return constantEqual(value, `${config.login}:${config.testKey}`);
}
export const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const isInteger = value => Number.isSafeInteger(value) && value >= 0;

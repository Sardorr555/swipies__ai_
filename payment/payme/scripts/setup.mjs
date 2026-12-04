import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
if (existsSync('.env')) {
  console.log('.env already exists; no settings or keys were overwritten.');
} else {
  const secret = () => randomBytes(32).toString('hex');
  const content = readFileSync('.env.example', 'utf8')
    .replace(/^PAYME_TEST_KEY=$/m, `PAYME_TEST_KEY=local-simulator-${secret()}`)
    .replace(/^INTEGRATION_API_KEY=$/m, `INTEGRATION_API_KEY=${secret()}`);
  writeFileSync('.env', content, { mode: 0o600, flag: 'wx' });
  console.log('Created .env for LOCAL backend verification. Official checkout needs your Payme test cash register.');
}
mkdirSync('data', { recursive: true });
console.log('Run npm start, then open http://127.0.0.1:4318');

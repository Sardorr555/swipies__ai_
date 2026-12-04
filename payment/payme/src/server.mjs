import { loadConfig } from './config.mjs';
import { createApp } from './app.mjs';
const config = loadConfig();
const { server } = createApp(config);
server.on('error', error => { console.error(`Cannot start server: ${error.code || error.name}`); process.exitCode = 1; });
server.listen(config.port, config.host, () => {
  console.log(`Payment module: ${config.baseUrl}`);
  console.log(`Mode: ${config.mode === 'demo' ? 'LOCAL BACKEND TESTS (official Payme checkout not configured)' : config.mode === 'setup' ? 'AWAITING PAYME CASH REGISTER (RPC authorization and new orders disabled)' : 'PAYME SANDBOX (official test checkout)'}`);
  console.log(`Merchant endpoint: ${config.baseUrl}/api/payme`);
});
const shutdown = () => { server.close(); server.closeAllConnections(); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

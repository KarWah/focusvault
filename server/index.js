#!/usr/bin/env node
// FocusVault server entry point.
const config = require('./config');
const app = require('./app');
const notify = require('./notify');
const { db } = require('./db');

const server = app.listen(config.PORT, config.HOST, () => {
  console.log(`FocusVault server on http://${config.HOST}:${config.PORT} (data: ${config.DATA_DIR})`);
});
server.requestTimeout = 0;        // large uploads / long video streams
server.headersTimeout = 60000;
server.keepAliveTimeout = 30000;
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${config.PORT} is already in use — is FocusVault already running?` : e);
  process.exit(1);
});

notify.start();

function shutdown(sig) {
  console.log(`${sig}: shutting down`);
  server.close(() => {
    try { db.close(); } catch { /* already closed */ }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

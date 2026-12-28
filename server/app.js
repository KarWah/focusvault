const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const config = require('./config');
const db = require('./db');
const auth = require('./auth');
const store = require('./blobstore');
const vault = require('./vault');
const notify = require('./notify');
const { inlineContentType, mimeFromName, makeThumbnail } = require('./media');

fs.rmSync(config.UPLOAD_DIR, { recursive: true, force: true });
fs.mkdirSync(config.UPLOAD_DIR, { recursive: true, mode: 0o700 });

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback'); // tailscale serve proxies from 127.0.0.1 and sets X-Forwarded-*

// ---------- helpers ----------const { HttpError, isLocal, isLoopbackPeer } = require('./http');

// ---------- global middleware ----------
// Host allowlist: blocks DNS-rebinding attacks from web pages opened in a local browser.
app.use((req, res, next) => {
  const host = (req.headers['x-forwarded-host'] && isLoopbackPeer(req) ? req.headers['x-forwarded-host'] : req.headers.host || '')
    .toLowerCase().replace(/:\d+$/, '');
  const ok = host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
    || host.endsWith('.ts.net') || config.EXTRA_HOSTS.includes(host);
  if (!ok) return res.status(421).json({ error: 'Host not allowed' });
  next();
});
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

// Only parse real JSON bodies, so cross-site "simple" form/text posts carry no data.
app.use('/api', express.json({ limit: '12mb' }));
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  if (['POST', 'PUT', 'PATCH'].includes(req.method) && !req.is('application/json') && !req.is('multipart/form-data')) {
    // Body-less POSTs (lock, test) are sent with an empty JSON body by the client.
    return res.status(415).json({ error: 'Expected application/json' });
  }
  next();
});

// ---------- general ----------
app.get('/api/client', (req, res) => res.json({ local: isLocal(req) }));
app.get('/api/health', (req, res) => res.json({ ok: true }));

for (const mod of ['todos', 'notifications', 'google', 'vault', 'theme', 'local']) require(`./routes/${mod}`)(app);
app.all('/api/*splat', (req, res) => res.status(404).json({ error: 'Not found' }));

// ---------- static UI ----------
app.use(express.static(config.DIST_DIR, {
  index: false,
  setHeaders(res, file) {
    const base = path.basename(file);
    if (base === 'index.html' || base === 'sw.js' || base.endsWith('.webmanifest')) res.setHeader('Cache-Control', 'no-cache');
    else if (/\.[0-9a-f]{8,}\./.test(base)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  },
}));
app.get(/^\/(?!api\/).*/, (req, res) => {
  const index = path.join(config.DIST_DIR, 'index.html');
  if (!fs.existsSync(index)) return res.status(503).type('text').send('UI not built yet. Run: npm run build');
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(index);
});

// ---------- errors ----------
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: err.message });
  }
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error(err);
  if (res.headersSent) return res.destroy();
  res.status(status).json({ error: status >= 500 ? 'Internal error' : err.message, ...(err.retryAfter ? { retryAfter: err.retryAfter } : {}) });
});

module.exports = app;

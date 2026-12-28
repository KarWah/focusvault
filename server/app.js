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
// tailscale serve / a reverse proxy sets X-Forwarded-*; only trust it from configured peers.
app.set('trust proxy', /^\d+$/.test(config.TRUST_PROXY) ? Number(config.TRUST_PROXY) : config.TRUST_PROXY);

const { isLocal } = require('./http');
const appauth = require('./appauth');

// ---------- global middleware ----------
// Host allowlist: blocks DNS-rebinding attacks from web pages opened in a local browser.
// req.hostname honours X-Forwarded-Host only from trusted proxies.
app.use((req, res, next) => {
  const host = String(req.hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  const loopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  const ok = loopback || config.EXTRA_HOSTS.includes(host) || (!config.PUBLIC && host.endsWith('.ts.net'));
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

// ---------- app login (public mode only) ----------
// First-run account creation needs a one-time setup code printed to the server log (or set via
// FOCUSVAULT_SETUP_CODE), so nobody who finds a fresh deployment first can claim it.
const setupCode = config.PUBLIC && !appauth.isSetUp()
  ? (process.env.FOCUSVAULT_SETUP_CODE || require('crypto').randomBytes(5).toString('hex'))
  : null;
if (setupCode && !process.env.FOCUSVAULT_SETUP_CODE) console.log(`First run: create your account in the app with setup code ${setupCode}`);

app.get('/api/auth/status', (req, res) => res.json({
  required: config.PUBLIC, loggedIn: !config.PUBLIC || appauth.sessionValid(req), setup: !config.PUBLIC || appauth.isSetUp(),
}));
app.post('/api/auth/setup', async (req, res) => {
  if (!config.PUBLIC) return res.status(404).json({ error: 'Not in public mode' });
  if (appauth.isSetUp()) return res.status(409).json({ error: 'Account already exists' });
  const a = Buffer.from(String(req.body?.setupCode || '')), b = Buffer.from(setupCode || '');
  if (!setupCode || a.length !== b.length || !require('crypto').timingSafeEqual(a, b)) {
    return res.status(403).json({ error: 'Wrong setup code (see the server log)' });
  }
  await appauth.setup(req.body?.username, req.body?.password);
  appauth.startSession(req, res);
  res.json({ ok: true });
});
app.post('/api/auth/login', async (req, res) => {
  if (!config.PUBLIC) return res.json({ ok: true });
  await appauth.login(req.body?.username, req.body?.password);
  appauth.startSession(req, res);
  res.json({ ok: true });
});
app.post('/api/auth/logout', (req, res) => {
  appauth.endSession(req, res);
  res.json({ ok: true });
});

// Everything else under /api needs the app session in public mode. The Google OAuth callback is
// a cross-site redirect (SameSite=Strict cookies are not sent); it is protected by state + PKCE.
const OPEN = new Set(['/api/health', '/api/auth/status', '/api/google/callback']);
app.use('/api', (req, res, next) => {
  if (!config.PUBLIC || OPEN.has(req.originalUrl.split('?')[0]) || appauth.sessionValid(req)) return next();
  res.status(401).json({ error: 'Please log in', code: 'app_login' });
});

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
  // root option: the dotfile check then ignores hidden folders in DIST_DIR itself (e.g. ~/.local/share).
  res.sendFile('index.html', { root: config.DIST_DIR });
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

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

// ---------- helpers ----------
class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; Object.assign(this, extra); }
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const intId = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Invalid id');
  return n;
};
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const CATEGORIES = ['work', 'personal', 'shopping', 'health', 'other'];
const EVENT_TYPES = ['note', 'birthday', 'deadline'];

function str(v, field, { max = 2000, required = false, allowNull = true } = {}) {
  if (v === undefined) { if (required) throw new HttpError(400, `${field} is required`); return undefined; }
  if (v === null || v === '') { if (required || !allowNull) throw new HttpError(400, `${field} is required`); return null; }
  if (typeof v !== 'string') throw new HttpError(400, `${field} must be text`);
  const s = v.trim();
  if (required && !s) throw new HttpError(400, `${field} is required`);
  return s.slice(0, max);
}
function pattern(v, field, re) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (typeof v !== 'string' || !re.test(v)) throw new HttpError(400, `Invalid ${field}`);
  return v;
}
function oneOf(v, field, list) {
  if (v === undefined) return undefined;
  if (!list.includes(v)) throw new HttpError(400, `Invalid ${field}`);
  return v;
}
const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

// A request is "local" when it comes straight from this machine, not proxied by tailscale serve.
function isLocal(req) {
  const ra = req.socket.remoteAddress || '';
  const loopback = ra === '127.0.0.1' || ra === '::1' || ra === '::ffff:127.0.0.1';
  return loopback && !req.headers['x-forwarded-for'] && !req.headers['tailscale-user-login'];
}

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
function isLoopbackPeer(req) {
  const ra = req.socket.remoteAddress || '';
  return ra === '127.0.0.1' || ra === '::1' || ra === '::ffff:127.0.0.1';
}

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

// ---------- todos ----------
function todoInput(b, creating) {
  return compact({
    title: str(b.title, 'title', { max: 500, required: creating, allowNull: false }),
    description: str(b.description, 'description', { max: 5000 }),
    completed: b.completed === undefined ? undefined : !!b.completed,
    priority: oneOf(b.priority, 'priority', PRIORITIES),
    category: oneOf(b.category, 'category', CATEGORIES),
    dueDate: pattern(b.dueDate, 'dueDate', DATE_RE),
    dueTime: pattern(b.dueTime, 'dueTime', TIME_RE),
  });
}
app.get('/api/todos', (req, res) => res.json(db.todos.list()));
app.post('/api/todos', (req, res) => res.status(201).json(db.todos.create(todoInput(req.body || {}, true))));
app.patch('/api/todos/:id', (req, res) => {
  const t = db.todos.update(intId(req.params.id), todoInput(req.body || {}, false));
  if (!t) throw new HttpError(404, 'Task not found');
  res.json(t);
});
app.delete('/api/todos/:id', (req, res) => {
  if (!db.todos.remove(intId(req.params.id))) throw new HttpError(404, 'Task not found');
  res.json({ ok: true });
});

// ---------- events ----------
function eventInput(b, creating) {
  return compact({
    title: str(b.title, 'title', { max: 500, required: creating, allowNull: false }),
    date: creating || b.date !== undefined ? pattern(b.date ?? '', 'date', DATE_RE) ?? (() => { throw new HttpError(400, 'date is required'); })() : undefined,
    type: oneOf(b.type, 'type', EVENT_TYPES),
    notify: b.notify === undefined ? undefined : !!b.notify,
    notifyTime: pattern(b.notifyTime, 'notifyTime', TIME_RE),
  });
}
app.get('/api/events', (req, res) => res.json(db.events.list()));
app.post('/api/events', (req, res) => res.status(201).json(db.events.create(eventInput(req.body || {}, true))));
app.patch('/api/events/:id', (req, res) => {
  const e = db.events.update(intId(req.params.id), eventInput(req.body || {}, false));
  if (!e) throw new HttpError(404, 'Note not found');
  res.json(e);
});
app.delete('/api/events/:id', (req, res) => {
  if (!db.events.remove(intId(req.params.id))) throw new HttpError(404, 'Note not found');
  res.json({ ok: true });
});

// ---------- notifications ----------
app.get('/api/notifications/settings', (req, res) => res.json(notify.settings()));
app.put('/api/notifications/settings', (req, res) => res.json(notify.saveSettings(req.body || {})));
app.post('/api/notifications/test', wrap(async (req, res) => {
  const result = await notify.sendAll({ title: 'FocusVault test', body: 'Notifications are working.', tag: 'test', url: '/' });
  if (!result.push && !result.telegram) throw new HttpError(400, 'No device is subscribed and Telegram is not configured');
  res.json({ ok: true, sent: result });
}));
app.get('/api/push/key', (req, res) => res.json({ publicKey: notify.vapidKeys().publicKey }));
app.post('/api/push/subscribe', (req, res) => {
  const sub = req.body?.subscription;
  if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) {
    throw new HttpError(400, 'Invalid push subscription');
  }
  db.push.add({ endpoint: sub.endpoint, expirationTime: sub.expirationTime ?? null, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } });
  res.json({ ok: true });
});
app.post('/api/push/unsubscribe', (req, res) => {
  if (typeof req.body?.endpoint === 'string') db.push.remove(req.body.endpoint);
  res.json({ ok: true });
});

// ---------- vault auth ----------
app.get('/api/vault/status', (req, res) => {
  const s = auth.sessionFor(req);
  res.json({ setup: auth.isSetUp(), unlocked: !!s, hiddenUnlocked: !!s?.hiddenUnlocked, hasPin: auth.hasPin() });
});
app.post('/api/vault/setup', wrap(async (req, res) => {
  await auth.setup(req.body?.password);
  auth.startSession(req, res);
  res.json({ ok: true });
}));
app.post('/api/vault/unlock', wrap(async (req, res) => {
  if (!auth.isSetUp()) throw new HttpError(409, 'Vault is not set up yet');
  await auth.unlock(req.body?.password);
  auth.startSession(req, res);
  vault.migrateAllInBackground(auth.getKey);
  res.json({ ok: true });
}));
app.post('/api/vault/lock', (req, res) => {
  const s = auth.sessionFor(req);
  if (s) auth.endSession(s.token);
  res.clearCookie(auth.COOKIE, { path: '/' });
  res.json({ ok: true });
});

// everything below needs an unlocked session
function requireSession(req, res, next) {
  const s = auth.sessionFor(req);
  if (!s) return res.status(401).json({ error: 'Vault is locked' });
  req.session = s;
  req.key = auth.getKey();
  next();
}
const requireLocal = (req, res, next) => (isLocal(req) ? next() : res.status(403).json({ error: 'Only available on this PC' }));

app.post('/api/vault/pin', requireSession, wrap(async (req, res) => {
  if (auth.hasPin() && !req.session.hiddenUnlocked) throw new HttpError(403, 'Unlock private files first');
  await auth.setPin(req.body?.pin);
  req.session.data.hiddenUnlocked = true;
  res.json({ ok: true });
}));
app.post('/api/vault/pin/verify', requireSession, wrap(async (req, res) => {
  await auth.verifyPin(req.body?.pin);
  req.session.data.hiddenUnlocked = true;
  res.json({ ok: true });
}));

app.post('/api/vault/pin/lock', requireSession, (req, res) => {
  req.session.data.hiddenUnlocked = false;
  res.json({ ok: true });
});

// ---------- vault files ----------
app.get('/api/vault/files', requireSession, (req, res) => {
  const includeHidden = req.query.hidden === '1' || req.query.hidden === 'true';
  if (includeHidden && !req.session.hiddenUnlocked) throw new HttpError(403, 'Private files are locked');
  res.json({ files: db.files.list(includeHidden), hiddenCount: db.files.hiddenCount() });
});

app.get('/api/vault/assets', requireSession, (req, res) => res.json({ files: db.files.listAssets() }));

// Hidden files are only readable after the PIN (prevents fetching them by id), unless the
// theme uses them as background/sticker.
function visibleFile(req, id, { forRead = false } = {}) {
  const meta = db.files.get(id);
  const allowed = meta && (!meta.hidden || req.session.hiddenUnlocked || (forRead && vault.themeFileIds().has(meta.id)));
  if (!allowed) throw new HttpError(404, 'File not found');
  return meta;
}

function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start, end;
  if (m[1] === '') { start = Math.max(size - Number(m[2]), 0); end = size - 1; }
  else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
  if (start > end || start >= size) return 'unsatisfiable';
  return { start, end };
}

async function streamBlob(req, res, name, size, contentType, extraHeaders = {}) {
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);
  for (const [k, v] of Object.entries(extraHeaders)) res.setHeader(k, v);
  let start = 0, end = size - 1;
  const range = req.headers.range ? parseRange(req.headers.range, size) : null;
  if (range === 'unsatisfiable') {
    res.setHeader('Content-Range', `bytes */${size}`);
    return res.status(416).end();
  }
  if (range) {
    ({ start, end } = range);
    res.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  res.setHeader('Content-Length', size === 0 ? 0 : end - start + 1);
  if (req.method === 'HEAD' || size === 0) return res.end();
  try {
    await pipeline(Readable.from(store.readRange(req.key, name, start, end)), res);
  } catch (e) {
    if (e.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error(`stream ${name}: ${e.message}`);
    res.destroy();
  }
}

app.get('/api/vault/files/:id/content', requireSession, wrap(async (req, res) => {
  visibleFile(req, req.params.id, { forRead: true });
  const meta = await vault.ensureV2(req.key, req.params.id);
  const name = store.contentName(meta.id);
  const size = await store.plainSize(req.key, name);
  const headers = { 'Cache-Control': 'private, no-store' };
  if (req.query.download) {
    headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(meta.name)}`;
  } else {
    headers['Content-Disposition'] = `inline; filename*=UTF-8''${encodeURIComponent(meta.name)}`;
  }
  await streamBlob(req, res, name, size, req.query.download ? 'application/octet-stream' : inlineContentType(meta.mimeType), headers);
}));

app.get('/api/vault/files/:id/thumb', requireSession, wrap(async (req, res) => {
  const meta = visibleFile(req, req.params.id, { forRead: true });
  if (!meta.hasThumb) throw new HttpError(404, 'No thumbnail');
  const buf = await store.readAll(req.key, store.thumbName(meta.id));
  res.setHeader('Content-Type', meta.thumbMime);
  // Thumbnails are small and immutable per id; let the browser keep them for the session.
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.end(buf);
}));

const upload = multer({
  storage: multer.diskStorage({
    destination: config.UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, crypto.randomUUID()),
  }),
  limits: { fileSize: config.MAX_UPLOAD_BYTES, files: 200 },
});

app.post('/api/vault/files', requireSession, upload.array('files', 200), wrap(async (req, res) => {
  const out = [], errors = [];
  try {
    for (const f of req.files || []) {
      // multer decodes the filename as latin1; browsers send UTF-8
      const name = Buffer.from(f.originalname, 'latin1').toString('utf8');
      try { out.push(await vault.importFromPath(req.key, f.path, name, { asset: req.query.asset === '1' })); }
      catch (e) { errors.push({ name, error: e.message }); }
      finally { await fsp.rm(f.path, { force: true }); }
    }
  } finally {
    for (const f of req.files || []) await fsp.rm(f.path, { force: true }).catch(() => {});
  }
  res.status(out.length ? 201 : 400).json({ files: out, errors, ...(out.length ? {} : { error: errors[0]?.error || 'No files uploaded' }) });
}));

app.post('/api/vault/import-local', requireSession, requireLocal, wrap(async (req, res) => {
  const paths = Array.isArray(req.body?.paths) ? req.body.paths : [];
  const out = [], errors = [];
  for (const p of paths) {
    try {
      if (typeof p !== 'string' || !path.isAbsolute(p)) throw new Error('Invalid path');
      out.push(await vault.importFromPath(req.key, p, undefined, { asset: !!req.body.asset }));
    } catch (e) { errors.push({ path: p, error: e.message }); }
  }
  res.json({ files: out, errors });
}));

app.patch('/api/vault/files/:id', requireSession, (req, res) => {
  const meta = visibleFile(req, req.params.id);
  const { name, hidden, asset } = req.body || {};
  if (asset !== undefined) db.files.setAsset(meta.id, !!asset);
  if (name !== undefined) db.files.rename(meta.id, vault.cleanName(str(name, 'name', { max: 255, required: true })));
  if (hidden !== undefined) {
    if (!hidden && !req.session.hiddenUnlocked) throw new HttpError(403, 'Unlock private files first');
    db.files.setHidden(meta.id, !!hidden);
  }
  res.json(db.files.get(meta.id));
});

app.delete('/api/vault/files/:id', requireSession, wrap(async (req, res) => {
  visibleFile(req, req.params.id);
  await vault.removeFile(req.params.id);
  res.json({ ok: true });
}));

app.post('/api/vault/files/bulk', requireSession, wrap(async (req, res) => {
  const { ids, action } = req.body || {};
  if (!Array.isArray(ids) || !['delete', 'hide', 'unhide'].includes(action)) throw new HttpError(400, 'Invalid bulk request');
  if (action === 'unhide' && !req.session.hiddenUnlocked) throw new HttpError(403, 'Unlock private files first');
  let count = 0;
  for (const id of ids) {
    const meta = db.files.get(String(id));
    if (!meta || (meta.hidden && !req.session.hiddenUnlocked)) continue;
    if (action === 'delete') await vault.removeFile(meta.id);
    else db.files.setHidden(meta.id, action === 'hide');
    count++;
  }
  res.json({ ok: true, count });
}));

// ---------- theme ----------
const DEFAULT_THEME = {
  colors: { primary: '#e11d48', secondary: '#9f1239', accent: '#f472b6', background: '#0a0609', surface: '#160b12', text: '#f5e6ec' },
  background: null,
  backgroundImage: null,
};
const isMedia = (mime) => /^(image|video)\//.test(mime || '');
const clampNum = (v, min, max, d) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : d);
function mediaFile(fileId) {
  const meta = typeof fileId === 'string' ? db.files.get(fileId) : null;
  if (!meta || !isMedia(meta.mimeType)) throw new HttpError(400, 'Pick an image, GIF or video from the vault');
  return meta;
}

app.get('/api/vault/theme', requireSession, (req, res) => {
  const saved = db.getSetting('vaultTheme', {}) || {};
  const theme = {
    colors: { ...DEFAULT_THEME.colors, ...(saved.colors || {}) },
    background: saved.background || null,
    backgroundImage: saved.background ? null : saved.backgroundImage || null,
  };
  if (theme.background && !db.files.get(theme.background.fileId)) theme.background = null;
  res.json({ theme, stickers: db.stickers.list() });
});
app.put('/api/vault/theme', requireSession, (req, res) => {
  const t = req.body || {};
  const saved = db.getSetting('vaultTheme', {}) || {};
  const colors = {};
  for (const k of Object.keys(DEFAULT_THEME.colors)) {
    const v = t.colors?.[k];
    colors[k] = typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v) ? v : (saved.colors?.[k] || DEFAULT_THEME.colors[k]);
  }
  let background = saved.background || null;
  if (t.background === null) background = null;
  else if (t.background) {
    const meta = mediaFile(t.background.fileId);
    const fit = ['cover', 'contain', 'tile'].includes(t.background.fit) ? t.background.fit : 'cover';
    background = {
      fileId: meta.id, mimeType: meta.mimeType,
      fit: fit === 'tile' && !meta.mimeType.startsWith('image/') ? 'cover' : fit,
      position: str(t.background.position, 'position', { max: 40 }) || 'center center',
      dim: clampNum(t.background.dim, 0, 0.9, 0),
      blur: clampNum(t.background.blur, 0, 20, 0),
    };
  }
  db.setSetting('vaultTheme', { colors, background, backgroundImage: background ? null : saved.backgroundImage || null });
  res.json({ ok: true });
});
app.post('/api/vault/stickers', requireSession, (req, res) => {
  const b = req.body || {};
  const meta = mediaFile(b.fileId);
  res.status(201).json(db.stickers.create({
    id: crypto.randomUUID(), fileId: meta.id, mimeType: meta.mimeType,
    x: clampNum(b.x, -10000, 100000, 50), y: clampNum(b.y, -10000, 100000, 50),
    width: clampNum(b.width, 16, 4000, 150), height: clampNum(b.height, 16, 4000, 150),
    rotation: clampNum(b.rotation, -360, 360, 0), opacity: clampNum(b.opacity, 0.1, 1, 1),
    zIndex: clampNum(b.zIndex, 0, 100000, 10),
  }));
});
app.patch('/api/vault/stickers/:id', requireSession, (req, res) => { db.stickers.update(req.params.id, req.body || {}); res.json({ ok: true }); });
app.delete('/api/vault/stickers/:id', requireSession, (req, res) => { db.stickers.remove(req.params.id); res.json({ ok: true }); });
app.delete('/api/vault/stickers', requireSession, (req, res) => { db.stickers.clear(); res.json({ ok: true }); });

// ---------- local file picker (this PC only) ----------
app.get('/api/local/places', requireSession, requireLocal, wrap(async (req, res) => {
  const home = os.homedir();
  const out = { home };
  for (const [k, dir] of Object.entries({ pictures: 'Pictures', videos: 'Videos', downloads: 'Downloads', documents: 'Documents' })) {
    const p = path.join(home, dir);
    out[k] = await fsp.stat(p).then((s) => (s.isDirectory() ? p : null), () => null);
  }
  res.json(out);
}));

app.get('/api/local/dir', requireSession, requireLocal, wrap(async (req, res) => {
  const dir = path.resolve(String(req.query.path || os.homedir()));
  let entries;
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); }
  catch (e) { throw new HttpError(400, `Cannot open folder: ${e.code || e.message}`); }
  const items = [];
  for (const ent of entries) {
    if (ent.name.startsWith('.')) continue;
    const full = path.join(dir, ent.name);
    try {
      const st = await fsp.stat(full);
      const isDirectory = st.isDirectory();
      if (!isDirectory && !st.isFile()) continue;
      items.push({ name: ent.name, path: full, isDirectory, size: isDirectory ? 0 : st.size,
        mimeType: isDirectory ? 'directory' : mimeFromName(ent.name), modifiedAt: st.mtime.toISOString() });
    } catch { /* unreadable entry */ }
  }
  items.sort((a, b) => (a.isDirectory === b.isDirectory ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.isDirectory ? -1 : 1));
  const parent = path.dirname(dir);
  res.json({ path: dir, parent: parent === dir ? null : parent, items });
}));

// Small concurrency gate so scrolling a big folder doesn't spawn dozens of ffmpegs at once.
let active = 0;
const waiting = [];
const gate = async (fn) => {
  if (active >= 3) await new Promise((r) => waiting.push(r));
  active++;
  try { return await fn(); } finally { active--; waiting.shift()?.(); }
};
app.get('/api/local/thumb', requireSession, requireLocal, wrap(async (req, res) => {
  const p = path.resolve(String(req.query.path || ''));
  const st = await fsp.stat(p).catch(() => null);
  if (!st?.isFile()) throw new HttpError(404, 'Not found');
  const thumb = await gate(() => makeThumbnail(p, mimeFromName(p), 200));
  if (!thumb) throw new HttpError(404, 'No preview');
  res.setHeader('Content-Type', thumb.mime);
  res.setHeader('Cache-Control', 'private, max-age=600');
  res.end(thumb.buffer);
}));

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

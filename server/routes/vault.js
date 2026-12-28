// Route module: registered by server/app.js.
const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const config = require('../config');
const db = require('../db');
const auth = require('../auth');
const store = require('../blobstore');
const vault = require('../vault');
const notify = require('../notify');
const { inlineContentType, mimeFromName, makeThumbnail } = require('../media');
const {
  HttpError, wrap, intId, DATE_RE, TIME_RE, PRIORITIES, CATEGORIES, EVENT_TYPES,
  str, pattern, oneOf, compact, isLocal, requireSession, requireLocal,
} = require('../http');

module.exports = function register(app) {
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


app.post('/api/vault/password', requireSession, wrap(async (req, res) => {
  await auth.changePassword(req.session.token, req.body?.current, req.body?.next);
  res.json({ ok: true });
}));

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
};

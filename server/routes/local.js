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

};

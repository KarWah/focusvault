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
};

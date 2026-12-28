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
// ---------- notifications ----------
app.get('/api/notifications/settings', (req, res) => res.json(notify.settings()));
app.put('/api/notifications/settings', (req, res) => res.json(notify.saveSettings(req.body || {})));
app.post('/api/notifications/test', wrap(async (req, res) => {
  const result = await notify.sendAll({ title: 'FocusVault test', body: 'Notifications are working.', tag: 'test', url: '/' });
  if (!result.push) throw new HttpError(400, 'No device has push notifications turned on. Enable them under Settings → This device.');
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
};

// Route module: registered by server/app.js.
const db = require('../db');
const notify = require('../notify');
const { HttpError, wrap } = require('../http');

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

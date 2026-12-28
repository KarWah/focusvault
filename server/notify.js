// Reminder scheduler: Web Push to subscribed devices, Telegram as an optional fallback.
const https = require('https');
const webpush = require('web-push');
const { getSetting, setSetting, todos, events, push, sent } = require('./db');

function vapidKeys() {
  let keys = getSetting('vapidKeys');
  if (!keys) {
    keys = webpush.generateVAPIDKeys();
    setSetting('vapidKeys', keys);
  }
  return keys;
}

function settings() {
  return {
    enabled: !!getSetting('notificationsEnabled', false),
    reminderMinutes: Number(getSetting('reminderMinutes', 30)) || 30,
    telegramBotToken: getSetting('telegramBotToken', '') || '',
    telegramChatId: getSetting('telegramChatId', '') || '',
  };
}

function saveSettings(s) {
  if ('enabled' in s) setSetting('notificationsEnabled', !!s.enabled);
  if ('reminderMinutes' in s) setSetting('reminderMinutes', Math.max(1, Math.min(10080, Number(s.reminderMinutes) || 30)));
  if ('telegramBotToken' in s) setSetting('telegramBotToken', String(s.telegramBotToken || '').trim());
  if ('telegramChatId' in s) setSetting('telegramChatId', String(s.telegramChatId || '').trim());
  return settings();
}

const escapeHtml = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function telegram(token, chatId, text) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' });
    const req = https.request({
      hostname: 'api.telegram.org', path: `/bot${token}/sendMessage`, method: 'POST', timeout: 10000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try { const r = JSON.parse(data); r.ok ? resolve() : reject(new Error(r.description || 'Telegram error')); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Telegram timeout')));
    req.on('error', reject);
    req.end(body);
  });
}

// payload: { title, body, tag, url }
async function sendAll(payload) {
  const { publicKey, privateKey } = vapidKeys();
  let pushed = 0;
  for (const sub of push.list()) {
    try {
      await webpush.sendNotification(sub, JSON.stringify(payload), {
        vapidDetails: { subject: 'mailto:focusvault@localhost', publicKey, privateKey },
        TTL: 3600, urgency: 'high', topic: payload.tag?.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || undefined,
      });
      pushed++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) push.remove(sub.endpoint);
      else console.warn(`push failed: ${e.statusCode || ''} ${e.message}`);
    }
  }
  const s = settings();
  let tg = false;
  if (s.telegramBotToken && s.telegramChatId) {
    try {
      await telegram(s.telegramBotToken, s.telegramChatId, `<b>${escapeHtml(payload.title)}</b>\n${escapeHtml(payload.body)}`);
      tg = true;
    } catch (e) {
      console.warn(`telegram failed: ${e.message}`);
    }
  }
  return { push: pushed, telegram: tg };
}

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function at(dateStr, timeStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = (timeStr || '23:59').split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

async function tick() {
  const s = settings();
  if (!s.enabled) return;
  const now = new Date();
  const windowMs = s.reminderMinutes * 60000;

  for (const t of todos.list()) {
    if (t.completed || !t.dueDate) continue;
    const due = at(t.dueDate, t.dueTime);
    const left = due - now;
    if (left <= 0 || left > windowMs) continue;
    const key = `todo:${t.id}:${t.dueDate}:${t.dueTime || ''}`;
    if (sent.has(key)) continue;
    sent.mark(key);
    const mins = Math.round(left / 60000);
    const when = mins >= 120 ? `in ${Math.round(mins / 60)} h` : `in ${mins} min`;
    await sendAll({ title: `Due ${when}: ${t.title}`, body: t.description || `Priority: ${t.priority}`, tag: `todo-${t.id}`, url: '/' });
  }

  const today = localDate(now);
  for (const e of events.list()) {
    if (!e.notify || e.date !== today) continue;
    if (now < at(e.date, e.notifyTime || '09:00')) continue;
    const key = `event:${e.id}:${e.date}:${e.notifyTime || ''}`;
    if (sent.has(key)) continue;
    sent.mark(key);
    const label = { birthday: 'Birthday', deadline: 'Deadline', note: 'Note' }[e.type] || 'Note';
    await sendAll({ title: `${label}: ${e.title}`, body: e.notifyTime ? `Today at ${e.notifyTime}` : 'Today', tag: `event-${e.id}`, url: '/' });
  }
}

let timer = null;
function start() {
  if (timer) return;
  const run = () => tick().catch((e) => console.error('reminder tick failed:', e.message));
  // align roughly to the start of each minute
  setTimeout(() => { run(); timer = setInterval(run, 60000); }, (60 - new Date().getSeconds()) * 1000 + 500);
  setInterval(() => sent.prune(), 24 * 3600 * 1000).unref();
}

module.exports = { settings, saveSettings, sendAll, vapidKeys, start };

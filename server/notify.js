// Reminder + nudge scheduler: Web Push to subscribed devices, Telegram as an optional fallback.
const https = require('https');
const webpush = require('web-push');
const { getSetting, setSetting, todos, events, push, sent, completions } = require('./db');

function vapidKeys() {
  let keys = getSetting('vapidKeys');
  if (!keys) {
    keys = webpush.generateVAPIDKeys();
    setSetting('vapidKeys', keys);
  }
  return keys;
}

const progress = require('./progress');
const R = require('./recurrence');

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
// Flat settings with defaults. Nudges: morning plan, push at due time (with Done / Snooze actions),
// optional evening review, quiet hours. Times are local to `timezone`.
const DEFAULTS = {
  notificationsEnabled: false, reminderMinutes: 30,
  reminderEnabled: true, atDue: true,
  morningEnabled: true, morningTime: '08:30',
  eveningEnabled: false, eveningTime: '20:30',
  quietEnabled: true, quietStart: '22:00', quietEnd: '07:30',
};
const g = (k) => getSetting(k, DEFAULTS[k]);

function settings() {
  return {
    enabled: !!g('notificationsEnabled'),
    reminderEnabled: !!g('reminderEnabled'),
    reminderMinutes: Number(g('reminderMinutes')) || 30,
    atDue: !!g('atDue'),
    morningEnabled: !!g('morningEnabled'),
    morningTime: g('morningTime'),
    eveningEnabled: !!g('eveningEnabled'),
    eveningTime: g('eveningTime'),
    quietEnabled: !!g('quietEnabled'),
    quietStart: g('quietStart'),
    quietEnd: g('quietEnd'),
    timezone: progress.timeZone(),
    telegramBotToken: getSetting('telegramBotToken', '') || '',
    telegramChatId: getSetting('telegramChatId', '') || '',
  };
}

function badRequest(msg) { const e = new Error(msg); e.status = 400; return e; }

function saveSettings(s) {
  if ('enabled' in s) setSetting('notificationsEnabled', !!s.enabled);
  if ('reminderMinutes' in s) setSetting('reminderMinutes', Math.max(1, Math.min(10080, Number(s.reminderMinutes) || 30)));
  for (const k of ['reminderEnabled', 'atDue', 'morningEnabled', 'eveningEnabled', 'quietEnabled']) {
    if (k in s) setSetting(k, !!s[k]);
  }
  for (const k of ['morningTime', 'eveningTime', 'quietStart', 'quietEnd']) {
    if (!(k in s)) continue;
    if (typeof s[k] !== 'string' || !HHMM.test(s[k])) throw badRequest(`Invalid ${k}`);
    setSetting(k, s[k]);
  }
  if (s.timezone !== undefined && s.timezone !== null && s.timezone !== '') progress.setTimeZone(s.timezone);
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

// payload: { title, body, tag, url, actions?: [{action, title}], todoId? }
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

const mins = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const ACTIONS = [{ action: 'done', title: 'Done' }, { action: 'snooze', title: 'Snooze 1 h' }];
const MAX_LATE_MS = 12 * 3600 * 1000;     // don't push about things more than 12 h late (morning plan covers them)
const DAILY_WINDOW_MIN = 180;             // morning/evening nudges are sent within 3 h of their time

function inQuiet(s, time) {
  if (!s.quietEnabled) return false;
  const a = mins(s.quietStart); const b = mins(s.quietEnd); const t = mins(time);
  if (a === b) return false;
  return a < b ? t >= a && t < b : t >= a || t < b;
}
// A daily nudge whose time falls inside quiet hours is moved to the end of quiet hours.
const effectiveTime = (s, time) => (inQuiet(s, time) ? s.quietEnd : time);
function dailyDue(s, time, local) {
  const t = effectiveTime(s, time);
  const d = mins(local.time) - mins(t);
  return d >= 0 && d <= DAILY_WINDOW_MIN;
}

function morningPayload(local) {
  const open = todos.list().filter((t) => !t.completed && t.dueDate && t.dueDate <= local.date);
  const today = open.filter((t) => t.dueDate === local.date).length;
  const overdue = open.length - today;
  const notes = events.list().filter((e) => (e.recurrence ? R.occursOn(e.recurrence, e.date, local.date) : e.date === local.date)).length;
  const picked = progress.top3Ids(local.date).length > 0;
  let title;
  let body;
  if (!today && !overdue) {
    title = 'Nothing planned for today';
    body = 'Take two minutes to pick what matters today.';
  } else {
    title = `${plural(today, 'task')} today${overdue ? ` (${overdue} overdue)` : ''}`;
    body = picked ? 'Your top 3 are set. Start with the first one.' : 'Pick your top 3 to focus on.';
  }
  if (notes) body += ` ${plural(notes, 'note')} on the calendar.`;
  return { title, body, tag: 'morning', url: '/?view=today&top3=1' };
}

function eveningPayload(local) {
  const done = completions.onDay(local.date).length;
  const left = todos.list().filter((t) => !t.completed && t.dueDate && t.dueDate <= local.date).length;
  if (!done && !left) return null;
  return {
    title: done ? `You finished ${plural(done, 'task')} today` : 'Evening check-in',
    body: left ? `${left} left. Move ${left === 1 ? 'it' : 'them'} to tomorrow?` : 'All clear. Nice work.',
    tag: 'evening',
    url: '/?view=today&review=1',
  };
}

/**
 * One scheduler pass. `now` and `send` are injectable for tests. Returns the payloads sent.
 * De-duplicated through notifications_sent; anything due during quiet hours waits until they end.
 */
async function tick(now = new Date(), send = sendAll) {
  const s = settings();
  const out = [];
  if (!s.enabled) return out;
  const tz = s.timezone;
  const local = R.zoneParts(now, tz);
  const quiet = inQuiet(s, local.time);
  const emit = async (key, payload) => {
    sent.mark(key);
    if (!payload) return;
    out.push(payload);
    await send(payload);
  };

  // Morning plan (overdue tasks are folded in here instead of separate pushes).
  if (s.morningEnabled && !quiet && dailyDue(s, s.morningTime, local)) {
    const key = `morning:${local.date}`;
    if (!sent.has(key)) await emit(key, morningPayload(local));
  }

  // Task reminders: "X minutes before" (optional) and "at due time" with action buttons.
  const windowMs = s.reminderMinutes * 60000;
  const dueNow = [];
  for (const t of todos.list()) {
    if (t.completed || !t.dueDate || !t.dueTime) continue;
    const left = R.zonedInstant(t.dueDate, t.dueTime, tz) - now;
    if (s.reminderEnabled && left > 60000 && left <= windowMs && !quiet) {
      const key = `todo:${t.id}:${t.dueDate}:${t.dueTime}`;
      if (!sent.has(key)) {
        const m = Math.round(left / 60000);
        const when = m >= 120 ? `in ${Math.round(m / 60)} h` : `in ${m} min`;
        await emit(key, {
          title: `Due ${when}: ${t.title}`, body: t.description || `Priority: ${t.priority}`,
          tag: `todo-${t.id}`, url: `/?view=today&task=${t.id}`, todoId: t.id,
        });
      }
    }
    if (s.atDue && left <= 0 && -left <= MAX_LATE_MS && !quiet) {
      const key = `due:${t.id}:${t.dueDate}:${t.dueTime}`;
      if (!sent.has(key)) dueNow.push({ t, key, late: -left > 5 * 60000 });
    }
  }
  if (dueNow.length > 2) {
    for (const d of dueNow) sent.mark(d.key);
    const p = {
      title: `${dueNow.length} tasks are due`,
      body: dueNow.slice(0, 4).map((d) => d.t.title).join(', ') + (dueNow.length > 4 ? '…' : ''),
      tag: 'due-batch', url: '/?view=today',
    };
    out.push(p);
    await send(p);
  } else {
    for (const { t, key, late } of dueNow) {
      await emit(key, {
        title: t.title,
        body: late ? `Was due at ${t.dueTime}` : `Due now${t.description ? ` · ${t.description}` : ''}`,
        tag: `todo-${t.id}`, url: `/?view=today&task=${t.id}`, todoId: t.id, actions: ACTIONS,
      });
    }
  }

  // Calendar notes with a reminder (recurring ones on each occurrence).
  if (!quiet) {
    for (const e of events.list()) {
      if (!e.notify) continue;
      if (e.recurrence ? !R.occursOn(e.recurrence, e.date, local.date) : e.date !== local.date) continue;
      const late = now - R.zonedInstant(local.date, e.notifyTime || '09:00', tz);
      if (late < 0 || late > MAX_LATE_MS) continue;
      const key = `event:${e.id}:${local.date}:${e.notifyTime || ''}`;
      if (sent.has(key)) continue;
      const label = { birthday: 'Birthday', deadline: 'Deadline', note: 'Note' }[e.type] || 'Note';
      await emit(key, { title: `${label}: ${e.title}`, body: e.notifyTime ? `Today at ${e.notifyTime}` : 'Today', tag: `event-${e.id}`, url: '/?view=today' });
    }
  }

  // Evening review.
  if (s.eveningEnabled && !quiet && dailyDue(s, s.eveningTime, local)) {
    const key = `evening:${local.date}`;
    if (!sent.has(key)) await emit(key, eveningPayload(local));
  }
  return out;
}

let timer = null;
function start() {
  if (timer) return;
  const run = () => tick().catch((e) => console.error('reminder tick failed:', e.message));
  // align roughly to the start of each minute
  setTimeout(() => { run(); timer = setInterval(run, 60000); }, (60 - new Date().getSeconds()) * 1000 + 500);
  setInterval(() => sent.prune(), 24 * 3600 * 1000).unref();
}

module.exports = { settings, saveSettings, sendAll, vapidKeys, start, tick, inQuiet };

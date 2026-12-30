// Pure mapping between FocusVault items and Google Calendar event resources.
const crypto = require('crypto');

const TAG = 'focusvault';
const DONE = '✓ ';
const FOOTER_RE = /\n*—\s*FocusVault (task|note|birthday|deadline)[^\n]*$/;
const TYPE_COLOR = { note: '7', birthday: '6', deadline: '11' };       // peacock, tangerine, tomato
const PRIORITY_COLOR = { urgent: '11', high: '6', medium: null, low: null };
const DONE_COLOR = '8';                                                 // graphite
const WD = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

// FocusVault's configured time zone (progress settings) when available, else the server's.
function timeZone() {
  try {
    const tz = require('../progress').timeZone();
    if (tz) return tz;
  } catch { /* module not present */ }
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function addMinutes(ymd, hm, mins) {
  const d = new Date(`${ymd}T${hm}:00Z`);
  d.setUTCMinutes(d.getUTCMinutes() + mins);
  return d.toISOString().slice(0, 19); // floating local time, paired with timeZone
}

function parseRecurrence(r) {
  if (!r) return null;
  if (typeof r === 'string') { try { r = JSON.parse(r); } catch { return null; } }
  if (!r || !['daily', 'weekly', 'monthly', 'yearly'].includes(r.freq)) return null;
  return r;
}

/** Recurrence -> ['RRULE:…'] (timed: UNTIL must be UTC date-time per RFC 5545). */
function toRRule(rec, timed) {
  rec = parseRecurrence(rec);
  if (!rec) return null;
  const parts = [`FREQ=${rec.freq.toUpperCase()}`];
  const interval = Math.max(1, parseInt(rec.interval, 10) || 1);
  if (interval > 1) parts.push(`INTERVAL=${interval}`);
  if (rec.freq === 'weekly' && Array.isArray(rec.weekdays) && rec.weekdays.length) {
    parts.push(`BYDAY=${[...new Set(rec.weekdays)].filter(d => d >= 0 && d <= 6).sort().map(d => WD[d]).join(',')}`);
  }
  if (rec.until && /^\d{4}-\d{2}-\d{2}$/.test(rec.until)) {
    const u = rec.until.replace(/-/g, '');
    parts.push(`UNTIL=${timed ? `${u}T235959Z` : u}`);
  }
  return [`RRULE:${parts.join(';')}`];
}

/** ['RRULE:…', 'EXDATE…'] -> Recurrence | null (undefined when the rule can't be represented). */
function fromRRule(lines) {
  if (!lines || !lines.length) return null;
  const rule = lines.find(l => l.startsWith('RRULE:'));
  if (!rule) return null;
  const kv = Object.fromEntries(rule.slice(6).split(';').map(p => p.split('=')));
  const freq = (kv.FREQ || '').toLowerCase();
  if (!['daily', 'weekly', 'monthly', 'yearly'].includes(freq)) return undefined;
  if (kv.COUNT || kv.BYSETPOS || kv.BYMONTHDAY || kv.BYMONTH || kv.BYYEARDAY || kv.BYWEEKNO) return undefined;
  const rec = { freq, interval: Math.max(1, parseInt(kv.INTERVAL, 10) || 1) };
  if (kv.BYDAY) {
    if (freq !== 'weekly') return undefined;
    const days = kv.BYDAY.split(',').map(d => WD.indexOf(d));
    if (days.some(d => d < 0)) return undefined; // e.g. "1MO" (nth weekday) unsupported
    rec.weekdays = days.sort();
  }
  if (kv.UNTIL) rec.until = `${kv.UNTIL.slice(0, 4)}-${kv.UNTIL.slice(4, 6)}-${kv.UNTIL.slice(6, 8)}`;
  try {
    const R = require('../recurrence');
    return R.normalize(rec) ?? undefined; // FocusVault's own validation (throws on invalid)
  } catch (e) {
    return e.code === 'MODULE_NOT_FOUND' ? rec : undefined;
  }
}

const RECENT_DONE_MS = 30 * 864e5;
/** Should this local item have a Google event at all? */
function eligible(kind, item, opts) {
  if (!item) return false;
  if (kind === 'todo') {
    if (!opts.syncTasks || !item.dueDate) return false;
    // Don't flood the calendar with old history; already-linked items keep their event.
    if (item.completed && !opts.linked) {
      const at = Date.parse(item.completedAt || '');
      if (!at || Date.now() - at > RECENT_DONE_MS) return false;
    }
    return true;
  }
  return !!opts.syncNotes && !!item.date;
}

function eventRecurrence(item) {
  if (item.recurrence !== undefined) return item.recurrence;
  return item.type === 'birthday' ? { freq: 'yearly', interval: 1 } : null;
}

/** Local item -> Google event body (the fields we own). */
function toGoogle(kind, item) {
  const tz = timeZone();
  if (kind === 'todo') {
    const timed = !!item.dueTime;
    const start = timed ? { dateTime: `${item.dueDate}T${item.dueTime}:00`, timeZone: tz, date: null } : { date: item.dueDate, dateTime: null, timeZone: null };
    const end = timed ? { dateTime: addMinutes(item.dueDate, item.dueTime, 30), timeZone: tz, date: null } : { date: addDays(item.dueDate, 1), dateTime: null, timeZone: null };
    const rec = item.completed ? null : toRRule(item.recurrence, timed);
    const footer = `— FocusVault task · priority ${item.priority || 'medium'}${item.category ? ` · ${item.category}` : ''}`;
    return {
      summary: (item.completed ? DONE : '') + (item.title || ''),
      description: [item.description, footer].filter(Boolean).join('\n\n'),
      start, end,
      recurrence: rec || [],
      transparency: item.completed || !timed ? 'transparent' : 'opaque',
      colorId: item.completed ? DONE_COLOR : PRIORITY_COLOR[item.priority] || null,
      extendedProperties: { private: { [TAG]: `todo:${item.id}` } },
    };
  }
  const type = item.type || 'note';
  return {
    summary: item.title || '',
    description: `— FocusVault ${type}`,
    start: { date: item.date, dateTime: null, timeZone: null },
    end: { date: addDays(item.date, 1), dateTime: null, timeZone: null },
    recurrence: toRRule(eventRecurrence(item), false) || [],
    transparency: 'transparent',
    colorId: TYPE_COLOR[type] || null,
    extendedProperties: { private: { [TAG]: `event:${item.id}` } },
  };
}

const hashBody = (body) => crypto.createHash('sha1').update(JSON.stringify(body)).digest('hex');

function tagOf(ev) {
  const t = ev?.extendedProperties?.private?.[TAG];
  const m = /^(todo|event):(\d+)$/.exec(t || '');
  return m ? { kind: m[1], localId: Number(m[2]) } : null;
}

/** Date/time of a Google event start in the server's zone. */
function startParts(ev) {
  if (ev.start?.date) return { date: ev.start.date, time: null };
  const dt = ev.start?.dateTime;
  if (!dt) return null;
  // dateTime carries an offset; render it in our zone.
  const d = new Date(dt);
  if (Number.isNaN(d.getTime())) return null;
  const p = {};
  for (const { type, value } of new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone(), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d)) p[type] = value;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${String(+p.hour % 24).padStart(2, '0')}:${p.minute}` };
}

const cleanDescription = (d) => {
  const s = String(d || '').replace(FOOTER_RE, '').trim();
  return s || null;
};

/**
 * Google event -> local field changes for an item of `kind` (only fields that differ from `current`).
 * `current` null = new item: returns the full create payload.
 */
function fromGoogle(kind, ev, current) {
  const sp = startParts(ev);
  if (!sp) return null;
  let title = String(ev.summary || '').trim() || '(untitled)';
  let completed;
  if (kind === 'todo' && title.startsWith(DONE.trim())) {
    title = title.slice(DONE.trim().length).trim() || '(untitled)';
    completed = true;
  } else if (kind === 'todo') completed = false;
  const next = {};
  const hasRec = current ? current.recurrence !== undefined : true;
  const rec = fromRRule(ev.recurrence);
  if (kind === 'todo') {
    Object.assign(next, { title, description: cleanDescription(ev.description), dueDate: sp.date, dueTime: sp.time });
    // Completion via the "✓" prefix only for one-off tasks (recurring ones roll forward in FocusVault).
    if (!(current && parseRecurrence(current.recurrence)) && !(rec)) next.completed = completed;
  } else {
    Object.assign(next, { title, date: sp.date });
  }
  if (hasRec && rec !== undefined) next.recurrence = rec;
  if (!current) return next;
  const changes = {};
  for (const [k, v] of Object.entries(next)) {
    const cur = k === 'recurrence' ? JSON.stringify(parseRecurrence(current[k])) : current[k] ?? null;
    const val = k === 'recurrence' ? JSON.stringify(v) : v ?? null;
    if (cur !== val) changes[k] = v;
  }
  return changes;
}

/** Google event (any calendar) -> GoogleEvent for display. */
function toDisplay(ev, cal) {
  const allDay = !!ev.start?.date;
  return {
    id: `${cal.id}:${ev.id}`,
    title: ev.summary || '(busy)',
    start: allDay ? ev.start.date : ev.start?.dateTime,
    end: allDay ? ev.end?.date : ev.end?.dateTime,
    allDay,
    htmlLink: ev.htmlLink || null,
    calendarName: cal.summaryOverride || cal.summary || cal.id,
    color: cal.backgroundColor || null,
  };
}

module.exports = { toGoogle, fromGoogle, toDisplay, hashBody, tagOf, eligible, toRRule, fromRRule, parseRecurrence, addDays, timeZone };

/** The instant of local midnight of `ymd` in FocusVault's zone. */
function zonedMidnight(ymd) {
  try { return require('../recurrence').zonedInstant(ymd, '00:00', timeZone()); } catch { return new Date(`${ymd}T00:00:00`); }
}
module.exports.zonedMidnight = zonedMidnight;

// Recurrence math + timezone helpers. Dependency-free CommonJS so the UI bundle can import it too
// (src/components/Planner/recurrence helpers re-export it).
//
// Recurrence { freq:'daily'|'weekly'|'monthly'|'yearly', interval:int>=1,
//              weekdays?: int[] (0=Sun..6, weekly only), until?: 'YYYY-MM-DD' } | null
//
// Occurrences are defined relative to an *anchor* date (the first due date of the series):
//   daily    anchor + k·interval days
//   weekly   the given weekdays (default: the anchor's weekday) in every interval-th week,
//            weeks counted Sunday-first from the anchor's week, never before the anchor
//   monthly  the anchor's day of month every interval months, clamped to the month's last day
//            (anchor Jan 31 -> Feb 28/29 -> Mar 31 -> Apr 30 …; it does not drift)
//   yearly   the anchor's month/day every interval years (Feb 29 -> Feb 28 in common years)
// `until` (inclusive) ends the series.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const FREQS = ['daily', 'weekly', 'monthly', 'yearly'];
const DAY = 86400000;

function badRequest(message) {
  const e = new Error(message);
  e.status = 400;
  return e;
}

const pad = (n) => String(n).padStart(2, '0');
const toMs = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const fromMs = (ms) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};
const isDate = (s) => typeof s === 'string' && DATE_RE.test(s) && fromMs(toMs(s)) === s;
const addDays = (s, n) => fromMs(toMs(s) + n * DAY);
const dow = (s) => new Date(toMs(s)).getUTCDay();
const daysBetween = (a, b) => Math.round((toMs(b) - toMs(a)) / DAY);
const daysInMonth = (y, m0) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();

function addMonthsClamped(anchor, months) {
  const y = +anchor.slice(0, 4);
  const m0 = +anchor.slice(5, 7) - 1 + months;
  const ty = y + Math.floor(m0 / 12);
  const tm = ((m0 % 12) + 12) % 12;
  const d = Math.min(+anchor.slice(8, 10), daysInMonth(ty, tm));
  return `${ty}-${pad(tm + 1)}-${pad(d)}`;
}

/** Validate/normalize. undefined -> undefined (not given), ''/null -> null, else Recurrence. Throws status 400. */
function normalize(r) {
  if (r === undefined) return undefined;
  if (r === null || r === '') return null;
  if (typeof r === 'string') {
    try { r = JSON.parse(r); } catch { throw badRequest('Invalid recurrence'); }
    if (r === null) return null;
  }
  if (typeof r !== 'object' || Array.isArray(r)) throw badRequest('Invalid recurrence');
  if (!FREQS.includes(r.freq)) throw badRequest('Invalid recurrence.freq');
  const interval = r.interval === undefined || r.interval === null ? 1 : Number(r.interval);
  if (!Number.isInteger(interval) || interval < 1 || interval > 999) throw badRequest('Invalid recurrence.interval');
  const out = { freq: r.freq, interval };
  if (r.weekdays !== undefined && r.weekdays !== null) {
    if (r.freq !== 'weekly') throw badRequest('recurrence.weekdays is only valid for weekly');
    if (!Array.isArray(r.weekdays) || !r.weekdays.length
      || !r.weekdays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) {
      throw badRequest('Invalid recurrence.weekdays');
    }
    out.weekdays = [...new Set(r.weekdays)].sort((a, b) => a - b);
  }
  if (r.until !== undefined && r.until !== null && r.until !== '') {
    if (!isDate(r.until)) throw badRequest('Invalid recurrence.until');
    out.until = r.until;
  }
  return out;
}

/** First occurrence strictly after `after` ('YYYY-MM-DD'), or null if the series has ended. */
function nextAfter(rec, anchor, after) {
  if (!rec || !isDate(anchor) || !isDate(after)) return null;
  const n = rec.interval || 1;
  let out = null;
  if (rec.freq === 'daily') {
    const diff = daysBetween(anchor, after);
    const k = diff < 0 ? 0 : Math.floor(diff / n) + 1;
    out = addDays(anchor, k * n);
  } else if (rec.freq === 'weekly') {
    const days = new Set(rec.weekdays && rec.weekdays.length ? rec.weekdays : [dow(anchor)]);
    const week0 = toMs(anchor) - dow(anchor) * DAY;
    let d = after < anchor ? anchor : addDays(after, 1);
    // Jump close to the next eligible week, then scan at most two eligible weeks.
    const weeksIn = Math.floor((toMs(d) - week0) / (7 * DAY));
    const skip = weeksIn % n;
    if (skip) d = fromMs(week0 + (weeksIn - skip + n) * 7 * DAY);
    for (let i = 0; i < 7 * n + 14; i++, d = addDays(d, 1)) {
      const w = Math.floor((toMs(d) - week0) / (7 * DAY));
      if (w % n === 0 && days.has(dow(d))) { out = d; break; }
    }
  } else {
    const step = rec.freq === 'yearly' ? 12 * n : n;
    const months = (+after.slice(0, 4) - +anchor.slice(0, 4)) * 12 + (+after.slice(5, 7) - +anchor.slice(5, 7));
    let k = Math.max(0, Math.floor(months / step) - 1);
    for (let i = 0; i < 6; i++, k++) {
      const c = addMonthsClamped(anchor, k * step);
      if (c > after) { out = c; break; }
    }
  }
  if (out && rec.until && out > rec.until) return null;
  return out;
}

const firstOnOrAfter = (rec, anchor, date) => nextAfter(rec, anchor, addDays(date, -1));
const occursOn = (rec, anchor, date) => !!rec && firstOnOrAfter(rec, anchor, date) === date;

/** Occurrence dates in [from, to] (inclusive), at most `limit`. */
function expand(rec, anchor, from, to, limit = 400) {
  const out = [];
  if (!rec) return out;
  let d = firstOnOrAfter(rec, anchor, from);
  while (d && d <= to && out.length < limit) {
    out.push(d);
    d = nextAfter(rec, anchor, d);
  }
  return out;
}

// ---------- timezone helpers (Intl only) ----------
const fmtCache = new Map();
function zoneFmt(tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
    fmtCache.set(tz, f);
  }
  return f;
}
function validTimeZone(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try { zoneFmt(tz); return true; } catch { return false; }
}
const defaultTimeZone = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
};
function wall(ms, tz) {
  const p = {};
  for (const { type, value } of zoneFmt(tz).formatToParts(new Date(ms))) p[type] = value;
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second };
}
/** Local calendar date/time of an instant in `tz`: { date:'YYYY-MM-DD', time:'HH:MM', dow }. */
function zoneParts(date, tz) {
  const w = wall(+date, tz);
  const iso = `${w.y}-${pad(w.mo)}-${pad(w.d)}`;
  return { date: iso, time: `${pad(w.h)}:${pad(w.mi)}`, dow: dow(iso) };
}
function offsetMs(ms, tz) {
  const w = wall(ms, tz);
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - Math.floor(ms / 1000) * 1000;
}
/** The instant at which the wall clock in `tz` shows dateStr timeStr ('HH:MM', default 23:59). */
function zonedInstant(dateStr, timeStr, tz) {
  const [hh, mm] = (timeStr || '23:59').split(':').map(Number);
  const guess = Date.UTC(+dateStr.slice(0, 4), +dateStr.slice(5, 7) - 1, +dateStr.slice(8, 10), hh, mm);
  const o1 = offsetMs(guess, tz);
  let t = guess - o1;
  const o2 = offsetMs(t, tz);
  if (o2 !== o1) t = guess - o2;
  return new Date(t);
}

module.exports = {
  FREQS, normalize, nextAfter, firstOnOrAfter, occursOn, expand,
  isDate, addDays, dow, daysBetween, addMonthsClamped,
  validTimeZone, defaultTimeZone, zoneParts, zonedInstant,
};

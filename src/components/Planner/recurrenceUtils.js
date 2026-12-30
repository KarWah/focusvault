// Client-side recurrence helpers. The occurrence math is shared with the server (server/recurrence.js).
import R from '../../../server/recurrence';

export const { nextAfter, firstOnOrAfter, occursOn, expand, normalize } = R;

const WD_SHORT = Array.from({ length: 7 }, (_, i) =>
  new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(new Date(2023, 0, 1 + i)) // 2023-01-01 = Sunday
);
export const WEEKDAY_NARROW = Array.from({ length: 7 }, (_, i) =>
  new Intl.DateTimeFormat(undefined, { weekday: 'narrow' }).format(new Date(2023, 0, 1 + i))
);
export const WEEKDAY_SHORT = WD_SHORT;
const monthDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const fullDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const parse = (iso) => new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
const listJoin = (arr) => (arr.length <= 1 ? arr.join('') : `${arr.slice(0, -1).join(', ')} & ${arr[arr.length - 1]}`);

const isWeekdays = (wd) => wd && wd.length === 5 && [1, 2, 3, 4, 5].every((d) => wd.includes(d));

/** Human summary: "Every day", "Weekdays", "Every Mon & Thu", "Every 2 weeks on Fri", "Monthly on the 31st"… */
export function summarize(rec, anchor) {
  if (!rec) return 'Never';
  const n = rec.interval || 1;
  let s;
  if (rec.freq === 'daily') s = n === 1 ? 'Every day' : `Every ${n} days`;
  else if (rec.freq === 'weekly') {
    const wd = rec.weekdays && rec.weekdays.length ? rec.weekdays : anchor ? [parse(anchor).getDay()] : [];
    if (n === 1 && isWeekdays(wd)) s = 'Weekdays';
    else if (n === 1 && wd.length === 7) s = 'Every day';
    else {
      const days = listJoin(wd.map((d) => WD_SHORT[d]));
      s = n === 1 ? `Every ${days}` : `Every ${n} weeks${days ? ` on ${days}` : ''}`;
    }
  } else if (rec.freq === 'monthly') {
    const day = anchor ? ` on the ${ordinal(parse(anchor).getDate())}` : '';
    s = n === 1 ? `Monthly${day}` : `Every ${n} months${day}`;
  } else {
    const day = anchor ? ` on ${monthDay.format(parse(anchor))}` : '';
    s = n === 1 ? `Yearly${day}` : `Every ${n} years${day}`;
  }
  if (rec.until) s += `, until ${fullDate.format(parse(rec.until))}`;
  return s;
}

/** Short label for chips/rows. */
export function shortLabel(rec) {
  if (!rec) return '';
  const n = rec.interval || 1;
  if (rec.freq === 'weekly' && n === 1 && isWeekdays(rec.weekdays)) return 'Weekdays';
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[rec.freq];
  if (n === 1) return { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' }[rec.freq];
  return `Every ${n} ${unit}s`;
}

/**
 * Events as dated instances in [from, to]. Recurring events are expanded (instance keeps the
 * event's fields, `date` = the occurrence, `seriesDate` = the original date).
 */
export function expandEvents(events, from, to) {
  const out = [];
  for (const e of events) {
    if (!e.recurrence) {
      if (e.date >= from && e.date <= to) out.push(e);
      continue;
    }
    for (const d of expand(e.recurrence, e.date, from, to, 400)) {
      out.push(d === e.date ? e : { ...e, date: d, seriesDate: e.date });
    }
  }
  return out;
}

/** Events happening on one date. */
export const eventsOn = (events, date) =>
  events.filter((e) => (e.recurrence ? occursOn(e.recurrence, e.date, date) : e.date === date));

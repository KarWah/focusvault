// Helpers for read-only Google events (see useGoogleEvents.js).
import { toISODate, toHHMM, addDays } from './taskUtils';

/** Local dates an event covers (all-day `end` is exclusive). */
export function googleDates(ev) {
  if (!ev || !ev.start) return [];
  if (ev.allDay) {
    const start = String(ev.start).slice(0, 10);
    const end = ev.end ? String(ev.end).slice(0, 10) : addDays(start, 1);
    const out = [];
    for (let d = start; d < end && out.length < 31; d = addDays(d, 1)) out.push(d);
    return out.length ? out : [start];
  }
  const s = new Date(ev.start);
  const e = ev.end ? new Date(ev.end) : s;
  const out = [toISODate(s)];
  const last = toISODate(new Date(e.getTime() - 1));
  while (out[out.length - 1] < last && out.length < 31) out.push(addDays(out[out.length - 1], 1));
  return out;
}

export const googleTime = (ev) => (ev.allDay ? null : toHHMM(new Date(ev.start)));

export const googleOn = (events, date) =>
  events
    .filter((ev) => googleDates(ev).includes(date))
    .sort((a, b) => (googleTime(a) || '').localeCompare(googleTime(b) || ''));

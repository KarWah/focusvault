import { useEffect, useState } from 'react';
import { api } from '../../api';

// Read-only events from the user's other Google calendars, for the calendar/day views.
//   const events = useGoogleEvents(from, to)  // Date or 'YYYY-MM-DD'; returns GoogleEvent[] ([] when not connected)
// GoogleEvent { id, title, start: ISO datetime | 'YYYY-MM-DD', end, allDay, htmlLink, calendarName, color }
// Results are cached per range (shared by all components) and refetched on window focus at most every 2 min.

const STALE_MS = 2 * 60 * 1000;
const EMPTY = [];
const cache = new Map(); // key -> { at, events, promise }
const listeners = new Set();
let connected = null; // null = unknown, false = skip requests until settings change

const pad = (n) => String(n).padStart(2, '0');
function ymd(d) {
  if (!d) return null;
  if (typeof d === 'string') return /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : null;
  if (d instanceof Date && !Number.isNaN(d.getTime())) return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return null;
}

// opts.fresh: ignore the 2-min staleness window; opts.recheck: ask even if last answer was "not connected".
function load(key, from, to, { fresh = false, recheck = false } = {}) {
  const hit = cache.get(key);
  if (hit && (hit.promise || (!fresh && Date.now() - hit.at < STALE_MS))) return;
  if (connected === false && !recheck && !fresh) return;
  const entry = { at: hit?.at || 0, events: hit?.events || EMPTY, promise: null };
  entry.promise = api.google
    .events(from, to)
    .then((r) => {
      connected = !!r.connected;
      entry.events = r.connected && Array.isArray(r.events) ? r.events : EMPTY;
    })
    .catch(() => { /* keep what we had (offline, 401 app login, …) */ })
    .finally(() => {
      entry.at = Date.now();
      entry.promise = null;
      listeners.forEach((fn) => fn());
    });
  cache.set(key, entry);
  if (cache.size > 24) cache.delete(cache.keys().next().value);
}

/** Drop cached events (call after connecting/disconnecting or changing visible calendars). */
export function invalidateGoogleEvents() {
  cache.clear();
  connected = null;
  listeners.forEach((fn) => fn(true));
}
if (typeof window !== 'undefined') {
  window.addEventListener('focusvault:google-changed', invalidateGoogleEvents);
}

export default function useGoogleEvents(fromDate, toDate) {
  const from = ymd(fromDate);
  const to = ymd(toDate);
  const key = from && to ? `${from}|${to}` : null;
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!key) return undefined;
    const rerender = (reload) => {
      if (reload) load(key, from, to, { fresh: true });
      setTick((n) => n + 1);
    };
    listeners.add(rerender);
    load(key, from, to);
    const onFocus = () => load(key, from, to, { recheck: true });
    const onVisible = () => document.visibilityState === 'visible' && onFocus();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      listeners.delete(rerender);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [key, from, to]);

  return (key && cache.get(key)?.events) || EMPTY;
}

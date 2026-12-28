// Two-way sync engine between FocusVault (todos + notes) and one Google calendar.
//
//  push (FocusVault -> Google): reconcile every eligible local item against google_links by
//    comparing a hash of the desired Google body; insert / patch / delete as needed. Triggered by
//    bus `change` events (debounced) and after every pull. Durable: nothing is queued in memory,
//    a missed push is simply found by the next reconcile.
//  pull (Google -> FocusVault): incremental events.list with a syncToken on the write calendar.
//    Echoes of our own writes are recognised by etag / `updated`. Conflicts: last writer wins,
//    comparing Google's `updated` with the time of the last local change of the item.
//
// All runs are serialised (one at a time); errors are recorded in state.lastError, never thrown
// out of the timers.
const db = require('../db');
const bus = require('../bus');
const { state, links } = require('./store');
const { calendar, GoogleError, credentials } = require('./client');
const M = require('./mapping');

const POLL_MS = Math.max(15000, Number(process.env.GOOGLE_POLL_MS) || 3 * 60 * 1000);
const DEBOUNCE_MS = Number(process.env.GOOGLE_DEBOUNCE_MS) || 2000;
const CAL_NAME = 'FocusVault';

const kinds = { todo: db.todos, event: db.events };
const isConnected = () => !!state.getSecret('refreshToken') && !!credentials();

let running = null;   // current run promise
let rerun = false;    // a push was requested while running
let pollTimer = null;
let debounceTimer = null;
let syncing = false;

// ---------- calendar selection ----------
async function ensureCalendar() {
  let id = state.get('calendarId');
  if (id) return id;
  // With full calendar access re-use an existing "FocusVault" calendar; with the minimal scopes
  // only calendars created by this OAuth client are writable, so always create our own.
  let existing = null;
  if (state.get('accessMode') === 'full' && /auth\/calendar(\s|$)/.test(state.get('grantedScope') || '')) {
    const cals = await calendar.listCalendars().catch(() => []);
    existing = cals.find(c => c.summary === CAL_NAME && c.accessRole === 'owner') || null;
  }
  const cal = existing || await calendar.createCalendar({
    summary: CAL_NAME, description: 'Tasks and notes synced with FocusVault. Events you add here become FocusVault tasks.',
    timeZone: M.timeZone(),
  });
  id = cal.id;
  state.set('calendarId', id);
  state.set('calendarOwned', true);
  state.set('calendarSummary', cal.summary || CAL_NAME);
  state.set('syncToken', null);
  return id;
}

// ---------- push ----------
async function push(calId) {
  const opts = { syncTasks: state.get('syncTasks'), syncNotes: state.get('syncNotes') };
  const stats = { inserted: 0, patched: 0, deleted: 0 };
  const seen = new Set();
  for (const kind of ['todo', 'event']) {
    for (const item of kinds[kind].list()) {
      const link = links.get(kind, item.id);
      seen.add(`${kind}:${item.id}`);
      if (!M.eligible(kind, item, { ...opts, linked: !!link })) {
        if (link) { await removeRemote(link); stats.deleted++; }
        continue;
      }
      const body = M.toGoogle(kind, item);
      const hash = M.hashBody(body);
      if (link && link.calendarId === calId && link.hash === hash) continue;
      let ev;
      if (link && link.calendarId === calId) {
        try {
          ev = await calendar.patchEvent(calId, link.googleEventId, body);
          stats.patched++;
        } catch (e) {
          if (e.status !== 404 && e.status !== 410) throw e;
          ev = null; // gone remotely while we had changes: recreate below
        }
      } else if (link) {
        await removeRemote(link); // write calendar changed
      }
      if (!ev) {
        ev = await calendar.insertEvent(calId, body);
        stats.inserted++;
      }
      links.save({
        kind, localId: item.id, calendarId: calId, googleEventId: ev.id, etag: ev.etag,
        updatedLocal: link?.updatedLocal || new Date().toISOString(), updatedRemote: ev.updated, hash,
      });
    }
  }
  // links whose local item is gone
  for (const link of links.all()) {
    if (!seen.has(`${link.kind}:${link.localId}`)) { await removeRemote(link); stats.deleted++; }
  }
  return stats;
}

async function removeRemote(link) {
  try {
    await calendar.deleteEvent(link.calendarId, link.googleEventId);
  } catch (e) {
    if (![404, 410, 403].includes(e.status)) throw e; // already gone / not ours anymore
  }
  links.remove(link.kind, link.localId);
}

// ---------- pull ----------
async function pull(calId) {
  const stats = { updated: 0, created: 0, removed: 0 };
  let syncToken = state.get('syncToken');
  let pageToken;
  let next = null;
  const items = [];
  for (;;) {
    let r;
    try {
      r = await calendar.listEvents(calId, syncToken
        ? { syncToken, pageToken, maxResults: 250 }
        : { pageToken, maxResults: 250, showDeleted: false });
    } catch (e) {
      if (e.status === 410 && syncToken) { // token expired: full resync
        state.set('syncToken', null);
        syncToken = null; pageToken = undefined; items.length = 0;
        continue;
      }
      throw e;
    }
    items.push(...(r.items || []));
    if (r.nextPageToken) { pageToken = r.nextPageToken; continue; }
    next = r.nextSyncToken || null;
    break;
  }
  const full = !syncToken;
  const importNew = !!state.get('calendarOwned');
  const present = new Set();
  for (const ev of items) {
    present.add(ev.id);
    applyRemote(calId, ev, { importNew }, stats);
  }
  if (full) {
    // Full listing: linked events that no longer exist were deleted while we weren't looking.
    for (const link of links.all()) {
      if (link.calendarId === calId && !present.has(link.googleEventId)) remoteDeleted(link, stats);
    }
  }
  state.set('syncToken', next);
  return stats;
}

function remoteDeleted(link, stats) {
  links.remove(link.kind, link.localId);
  const repo = kinds[link.kind];
  const item = repo.get(link.localId);
  if (!item) return;
  if (link.kind === 'todo') {
    // Safer than deleting: keep the task, just take it off the calendar.
    // (A recurring task always needs a due date in FocusVault, so its recurrence goes too.)
    if (item.dueDate) repo.update(item.id, { dueDate: null, dueTime: null, recurrence: null, recurAnchor: null, dueSetAt: null }, 'google');
  } else {
    repo.remove(item.id, 'google'); // a note can't exist without a date
  }
  stats.removed++;
}

function applyRemote(calId, ev, { importNew }, stats) {
  if (ev.recurringEventId) return; // single-instance exceptions of a series aren't mirrored
  let link = links.byEvent(calId, ev.id);
  if (ev.status === 'cancelled') {
    if (link) remoteDeleted(link, stats);
    return;
  }
  if (!link) {
    const tag = M.tagOf(ev);
    if (tag && kinds[tag.kind].get(tag.localId) && !links.get(tag.kind, tag.localId)) {
      // Our event, link lost (e.g. calendar re-selected): re-link and treat as a remote edit.
      link = { kind: tag.kind, localId: tag.localId, calendarId: calId, googleEventId: ev.id, hash: null };
    }
  }
  if (!link) {
    if (!importNew) return;
    const payload = M.fromGoogle('todo', ev, null);
    if (!payload) return;
    delete payload.completed;
    if (payload.recurrence) payload.recurAnchor = payload.dueDate;
    const item = db.todos.create(payload, 'google');
    // hash null -> next push rewrites the event in FocusVault's format (adds the tag)
    links.save({ kind: 'todo', localId: item.id, calendarId: calId, googleEventId: ev.id, etag: ev.etag,
      updatedLocal: null, updatedRemote: ev.updated, hash: null });
    stats.created++;
    return;
  }
  if (link.etag && link.etag === ev.etag) return; // our own write echoing back
  if (link.updatedRemote && ev.updated && Date.parse(ev.updated) <= Date.parse(link.updatedRemote)) return; // stale
  const repo = kinds[link.kind];
  const current = repo.get(link.localId);
  if (!current) return; // local delete pending; push removes the event
  const localDirty = link.hash !== null && link.hash !== M.hashBody(M.toGoogle(link.kind, current));
  if (localDirty && link.updatedLocal && Date.parse(link.updatedLocal) > Date.parse(ev.updated || 0)) {
    return; // conflict, local is newer: push will overwrite Google
  }
  const changes = M.fromGoogle(link.kind, ev, current) || {};
  if (link.kind === 'todo' && ('dueDate' in changes || 'recurrence' in changes)) {
    // Same bookkeeping as the todos route: a moved/re-ruled series re-anchors on its new start.
    const rec = 'recurrence' in changes ? changes.recurrence : current.recurrence;
    changes.recurAnchor = rec ? (changes.dueDate ?? current.dueDate) : null;
    if ('dueDate' in changes) changes.dueSetAt = new Date().toISOString();
  }
  let item = current;
  if (Object.keys(changes).length) {
    item = repo.update(link.localId, changes, 'google') || current;
    stats.updated++;
  }
  // hash null = never pushed in FocusVault's format yet: leave it so the next push normalises the event.
  links.save({ ...link, etag: ev.etag, updatedRemote: ev.updated,
    hash: link.hash === null ? null : M.hashBody(M.toGoogle(link.kind, item)) });
}

// ---------- orchestration ----------
async function runOnce({ pullFirst = true } = {}) {
  if (!isConnected() || state.get('needsReconnect')) return null;
  syncing = true;
  try {
    let calId = await ensureCalendar();
    let pulled = null;
    if (pullFirst) {
      try {
        pulled = await pull(calId);
      } catch (e) {
        if (e.status !== 404) throw e;
        // The FocusVault calendar was deleted in Google (or belongs to another account): start over.
        state.set('calendarId', null);
        state.set('syncToken', null);
        calId = await ensureCalendar();
        pulled = await pull(calId);
      }
    }
    const pushed = await push(calId);
    state.set('lastSync', new Date().toISOString());
    state.set('lastError', null);
    return { pulled, pushed };
  } catch (e) {
    const msg = e instanceof GoogleError ? e.message : `Sync failed: ${e.message}`;
    state.set('lastError', { message: msg, at: new Date().toISOString(), status: e.status ?? null });
    if (!(e instanceof GoogleError)) console.error('[google] sync error', e);
    return { error: msg };
  } finally {
    syncing = false;
  }
}

/** Serialised run. Returns the result of the run that covers this request. */
function run(opts) {
  if (running) { rerun = true; return running; }
  running = runOnce(opts).finally(() => {
    running = null;
    if (rerun) { rerun = false; schedule(); }
  });
  return running;
}

function schedule() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => run({ pullFirst: false }), DEBOUNCE_MS);
  debounceTimer.unref?.();
}

function onChange({ kind, id, source }) {
  if (source === 'google' || !kinds[kind]) return; // ignore our own echoes
  if (!isConnected()) return;
  links.touch(kind, id, new Date().toISOString());
  schedule();
}

function start() {
  bus.on('change', onChange);
  stopPolling();
  pollTimer = setInterval(() => { if (isConnected()) run(); }, POLL_MS);
  pollTimer.unref?.();
  if (isConnected()) setTimeout(() => run(), 3000).unref?.();
}
function stopPolling() { clearInterval(pollTimer); pollTimer = null; }

/** Forget all sync state (links, sync token); remote events stay unless deleteRemote. */
async function resetMapping({ deleteRemote = false } = {}) {
  if (running) await running.catch(() => {});
  if (deleteRemote) {
    for (const link of links.all()) {
      try { await removeRemote(link); } catch { links.remove(link.kind, link.localId); }
    }
  }
  links.clear();
  state.set('syncToken', null);
}

module.exports = { start, run, schedule, resetMapping, isConnected, ensureCalendar, isSyncing: () => syncing, POLL_MS };

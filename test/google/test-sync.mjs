// End-to-end test of FocusVault's Google sync against fake-google.mjs.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// Run: node test/google/test-sync.mjs  (scratch data goes to ~/.cache/focusvault-dev, never the real vault)
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const S = path.join(process.env.FOCUSVAULT_TEST_DIR || path.join(os.homedir(), '.cache/focusvault-dev'), 'google');
fs.mkdirSync(S, { recursive: true });
const GP = 3899, FP = 3823;
const DATA = `${S}/data-test`;
fs.rmSync(DATA, { recursive: true, force: true });
fs.mkdirSync(DATA, { recursive: true });

const fake = spawn('node', [`${HERE}/fake-google.mjs`, String(GP)], { stdio: ['ignore', 'inherit', 'inherit'] });
const env = {
  ...process.env, FOCUSVAULT_DATA_DIR: DATA, PORT: String(FP),
  GOOGLE_AUTH_URL: `http://127.0.0.1:${GP}/auth`, GOOGLE_OAUTH_BASE: `http://127.0.0.1:${GP}`,
  GOOGLE_API_BASE: `http://127.0.0.1:${GP}/calendar/v3`, GOOGLE_POLL_MS: '600000', GOOGLE_DEBOUNCE_MS: '300',
};
delete env.GOOGLE_CLIENT_ID; delete env.GOOGLE_CLIENT_SECRET;
const log = fs.openSync(`${S}/server-test.log`, 'w');
const srv = spawn('node', ['server/index.js'], { cwd: REPO, env, stdio: ['ignore', log, log] });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (name, cond, extra = '') => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond ? '' : ' ' + extra}`); if (!cond) fails++; };
const B = `http://127.0.0.1:${FP}/api`;
async function api(method, path, body) {
  const r = await fetch(B + path, { method, headers: body !== undefined ? { 'Content-Type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
  const t = await r.text();
  try { return { status: r.status, body: JSON.parse(t) }; } catch { return { status: r.status, body: t }; }
}
const ctl = async (what, body = {}) => (await fetch(`http://127.0.0.1:${GP}/_ctl/${what}`, { method: 'POST', body: JSON.stringify(body) })).json();
const gstate = () => ctl('state');
const syncNow = () => api('POST', '/google/sync', {});
async function fvCal() {
  const s = await gstate();
  const id = (await api('GET', '/google/status')).body.calendar?.id;
  return s.calendars.find(c => c.id === id);
}
const liveEvents = async () => (await fvCal()).events.filter(e => e.status !== 'cancelled');
const findTag = async (tag) => { const m = (await fvCal()).events.filter(e => e.extendedProperties?.private?.focusvault === tag); return m.find(e => e.status !== 'cancelled') || m[0]; };

try {
  for (let i = 0; i < 40; i++) { try { await fetch(`${B}/health`); break; } catch { await sleep(150); } }

  // ---- configure + connect ----
  let st = (await api('GET', '/google/status')).body;
  ok('initially not configured', st.configured === false && st.connected === false);
  ok('redirect uri derived from request', st.redirectUri === `http://127.0.0.1:${FP}/api/google/callback`, st.redirectUri);
  let r = await api('GET', '/google/events?from=2030-01-01&to=2030-01-31');
  ok('events when not connected', r.body.connected === false && r.body.events.length === 0);
  ok('connect without client -> 400', (await api('POST', '/google/connect', {})).status === 400);
  st = (await api('PUT', '/google/config', { clientId: 'test.apps.googleusercontent.com', clientSecret: 'test-secret' })).body;
  ok('configured', st.configured && st.hasClientSecret && st.credentialsSource === 'settings');

  // A todo created before connecting is pushed by the initial sync.
  const pre = (await api('POST', '/todos', { title: 'Pre-existing', dueDate: '2030-01-05' })).body;
  const oldDone = (await api('POST', '/todos', { title: 'Old done no date' })).body;

  r = await api('POST', '/google/connect', {});
  const authUrl = new URL(r.body.url);
  ok('auth url has PKCE + offline + state', authUrl.searchParams.get('code_challenge_method') === 'S256' && authUrl.searchParams.get('access_type') === 'offline' && authUrl.searchParams.get('state'));
  ok('minimal scopes requested', authUrl.searchParams.get('scope').includes('calendar.app.created') && !/auth\/calendar(\s|$)/.test(authUrl.searchParams.get('scope')));
  const redir = await fetch(authUrl, { redirect: 'manual' });
  const cb = redir.headers.get('location');
  // replay with bad state first
  const bad = await fetch(cb.replace(/state=[^&]+/, 'state=nope'));
  ok('callback rejects unknown state', bad.status === 400);
  const cbres = await fetch(cb);
  const html = await cbres.text();
  ok('callback succeeds', cbres.status === 200 && html.includes('Google Calendar connected'), html.slice(0, 300));
  ok('callback state is single-use', (await fetch(cb)).status === 400);
  await sleep(800);
  st = (await api('GET', '/google/status')).body;
  ok('connected as primary email', st.connected && st.email === 'me@example.com', JSON.stringify(st));
  ok('dedicated calendar created', st.calendar && st.calendar.owned && st.calendar.summary === 'FocusVault');

  // ---- encryption at rest ----
  const sdb = new DatabaseSync(`${DATA}/vault.sqlite`, { readOnly: true });
  const rows = sdb.prepare("SELECT key, value FROM settings WHERE key LIKE 'google.%'").all();
  sdb.close();
  const dump = JSON.stringify(rows);
  ok('refresh token + client secret not stored in clear', !dump.includes('rt-1') && !dump.includes('test-secret') && dump.includes('refreshTokenEnc'));
  ok('server-secret is 0600', (fs.statSync(`${DATA}/server-secret`).mode & 0o777) === 0o600);

  // ---- push ----
  r = await syncNow();
  ok('sync now ok', r.status === 200 && !r.body.result?.error, JSON.stringify(r.body.result));
  let ev = await findTag(`todo:${pre.id}`);
  ok('pre-existing todo pushed as all-day', ev && ev.start.date === '2030-01-05' && ev.end.date === '2030-01-06' && ev.summary === 'Pre-existing');
  ok('undated todo not pushed', !(await findTag(`todo:${oldDone.id}`)));

  const t1 = (await api('POST', '/todos', { title: 'Call mom', description: 'about xmas', dueDate: '2030-01-10', dueTime: '18:30', priority: 'high' })).body;
  await sleep(900); // debounce-triggered push
  ev = await findTag(`todo:${t1.id}`);
  ok('timed todo pushed via bus (debounced)', ev && ev.start.dateTime === '2030-01-10T18:30:00' && ev.end.dateTime === '2030-01-10T19:00:00' && ev.start.timeZone, JSON.stringify(ev));
  ok('description has footer + priority color', ev && ev.description.startsWith('about xmas') && ev.description.includes('FocusVault task · priority high') && ev.colorId === '6');

  await api('PATCH', `/todos/${t1.id}`, { title: 'Call mum' });
  await syncNow();
  ev = await findTag(`todo:${t1.id}`);
  ok('local edit patched', ev.summary === 'Call mum');

  await api('PATCH', `/todos/${t1.id}`, { completed: true });
  await syncNow();
  ev = await findTag(`todo:${t1.id}`);
  ok('completed task marked ✓ + transparent + graphite', ev.summary === '✓ Call mum' && ev.transparency === 'transparent' && ev.colorId === '8' && ev.status !== 'cancelled');
  await api('PATCH', `/todos/${t1.id}`, { completed: false });
  await syncNow();
  ev = await findTag(`todo:${t1.id}`);
  ok('uncompleted restores', ev.summary === 'Call mum' && ev.transparency === 'opaque');

  const t2 = (await api('POST', '/todos', { title: 'Temp', dueDate: '2030-01-11' })).body;
  await syncNow();
  const t2ev = await findTag(`todo:${t2.id}`);
  await api('DELETE', `/todos/${t2.id}`);
  await syncNow();
  ok('local delete removes remote event', (await fvCal()).events.find(e => e.id === t2ev.id).status === 'cancelled');

  const t3 = (await api('POST', '/todos', { title: 'Unschedule me', dueDate: '2030-01-12' })).body;
  await syncNow();
  const t3ev = await findTag(`todo:${t3.id}`);
  await api('PATCH', `/todos/${t3.id}`, { dueDate: null });
  await syncNow();
  ok('clearing due date removes remote event', (await fvCal()).events.find(e => e.id === t3ev.id).status === 'cancelled');

  // notes / birthdays
  const n1 = (await api('POST', '/events', { title: 'Payday', date: '2030-01-15', type: 'deadline' })).body;
  const b1 = (await api('POST', '/events', { title: 'Anna birthday', date: '2030-02-01', type: 'birthday', recurrence: { freq: 'yearly', interval: 1 } })).body;
  await syncNow();
  ev = await findTag(`event:${n1.id}`);
  ok('note pushed all-day with type', ev && ev.start.date === '2030-01-15' && ev.description.includes('FocusVault deadline') && ev.colorId === '11');
  ev = await findTag(`event:${b1.id}`);
  ok('birthday yearly RRULE', ev && JSON.stringify(ev.recurrence) === '["RRULE:FREQ=YEARLY"]', JSON.stringify(ev?.recurrence));

  // recurring todo
  const rt = (await api('POST', '/todos', { title: 'Gym', dueDate: '2030-01-07', dueTime: '07:00', recurrence: { freq: 'weekly', interval: 2, weekdays: [1, 3], until: '2030-06-30' } })).body;
  await syncNow();
  ev = await findTag(`todo:${rt.id}`);
  ok('recurring todo -> RRULE', ev && ev.recurrence?.[0] === 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20300630T235959Z', JSON.stringify(ev?.recurrence));
  r = await api('PATCH', `/todos/${rt.id}`, { completed: true });
  ok('roll-forward happened (todo agent)', r.body.rolledOver === true && r.body.dueDate !== '2030-01-07', JSON.stringify(r.body));
  await syncNow();
  ev = await findTag(`todo:${rt.id}`);
  ok('series start moved after roll-forward', ev.start.dateTime === `${r.body.dueDate}T07:00:00` && ev.recurrence?.length === 1, JSON.stringify(ev.start));

  // ---- echo suppression ----
  await ctl('resetStats');
  await syncNow(); await syncNow();
  let calls = (await gstate()).stats.calls;
  ok('no writes when nothing changed (no ping-pong)', calls.every(c => c.startsWith('GET')), JSON.stringify(calls));

  // ---- pull: remote edit ----
  const cal = (await fvCal()).id;
  const preEv = await findTag(`todo:${pre.id}`);
  await ctl('edit', { cal, id: preEv.id, patch: { summary: 'Pre-existing (edited in Google)', description: 'new notes\n\n— FocusVault task · priority medium · personal', start: { date: '2030-01-06' }, end: { date: '2030-01-07' } } });
  await ctl('resetStats');
  await syncNow();
  let todo = (await api('GET', '/todos')).body.find(t => t.id === pre.id);
  ok('remote edit -> local update', todo.title === 'Pre-existing (edited in Google)' && todo.dueDate === '2030-01-06' && todo.description === 'new notes', JSON.stringify(todo));
  calls = (await gstate()).stats.calls;
  ok('remote edit not echoed back', !calls.some(c => c.startsWith('PATCH') || c.startsWith('POST')), JSON.stringify(calls));

  // remote: date -> timed
  await ctl('edit', { cal, id: preEv.id, patch: { start: { date: null, dateTime: '2030-01-06T09:15:00', timeZone: st.timeZone }, end: { date: null, dateTime: '2030-01-06T10:00:00', timeZone: st.timeZone } } });
  await syncNow();
  todo = (await api('GET', '/todos')).body.find(t => t.id === pre.id);
  ok('remote timed edit -> dueTime', todo.dueTime === '09:15', JSON.stringify(todo));

  // remote ✓ prefix completes a one-off task
  await ctl('edit', { cal, id: preEv.id, patch: { summary: '✓ Pre-existing (edited in Google)' } });
  await syncNow();
  todo = (await api('GET', '/todos')).body.find(t => t.id === pre.id);
  ok('remote ✓ completes one-off', todo.completed === true && todo.title === 'Pre-existing (edited in Google)');

  // remote recurrence edit
  const rtEv = await findTag(`todo:${rt.id}`);
  await ctl('edit', { cal, id: rtEv.id, patch: { recurrence: ['RRULE:FREQ=DAILY;INTERVAL=3'] } });
  await syncNow();
  todo = (await api('GET', '/todos')).body.find(t => t.id === rt.id);
  ok('remote RRULE edit -> recurrence', JSON.stringify(todo.recurrence) === '{"freq":"daily","interval":3}', JSON.stringify(todo.recurrence));

  // ---- pull: remote new event -> todo ----
  const created = await ctl('create', { cal, event: { summary: 'Created on phone', description: 'bring id', start: { dateTime: '2030-01-20T14:00:00' }, end: { dateTime: '2030-01-20T15:00:00' } } });
  await syncNow();
  todo = (await api('GET', '/todos')).body.find(t => t.title === 'Created on phone');
  ok('remote new event -> new todo', todo && todo.dueDate === '2030-01-20' && todo.dueTime === '14:00' && todo.description === 'bring id', JSON.stringify(todo));
  ev = (await fvCal()).events.find(e => e.id === created.id);
  ok('imported event tagged + normalised', ev.extendedProperties?.private?.focusvault === `todo:${todo?.id}` && ev.description.includes('FocusVault task'));
  await ctl('resetStats');
  await syncNow();
  calls = (await gstate()).stats.calls;
  ok('imported event stable afterwards', calls.every(c => c.startsWith('GET')), JSON.stringify(calls));
  const before = (await api('GET', '/todos')).body.length;
  // events in other calendars are NOT imported
  await ctl('create', { cal: 'me@example.com', event: { summary: 'Primary only', start: { date: '2030-01-21' }, end: { date: '2030-01-22' } } });
  await syncNow();
  ok('primary calendar events not imported', (await api('GET', '/todos')).body.length === before);

  // ---- pull: remote delete ----
  await ctl('delete', { cal, id: created.id });
  await syncNow();
  todo = (await api('GET', '/todos')).body.find(t => t.id === todo.id);
  ok('remote delete -> task kept, unscheduled', todo && todo.dueDate === null && todo.dueTime === null, JSON.stringify(todo));
  const n1ev = await findTag(`event:${n1.id}`);
  await ctl('delete', { cal, id: n1ev.id });
  await syncNow();
  ok('remote delete of note -> note deleted', !(await api('GET', '/events')).body.some(e => e.id === n1.id));

  // ---- conflicts (last writer wins) ----
  const t1ev = await findTag(`todo:${t1.id}`);
  await api('PATCH', `/todos/${t1.id}`, { title: 'Local first' });
  await sleep(20);
  await ctl('edit', { cal, id: t1ev.id, patch: { summary: 'Remote later' } });
  await syncNow();
  todo = (await api('GET', '/todos')).body.find(t => t.id === t1.id);
  ok('conflict: newer remote wins', todo.title === 'Remote later', todo.title);
  ok('conflict: remote stays', (await findTag(`todo:${t1.id}`)).summary === 'Remote later');
  await ctl('edit', { cal, id: t1ev.id, patch: { summary: 'Remote first' } });
  await sleep(20);
  await api('PATCH', `/todos/${t1.id}`, { title: 'Local later' });
  await syncNow();
  todo = (await api('GET', '/todos')).body.find(t => t.id === t1.id);
  ok('conflict: newer local wins', todo.title === 'Local later' && (await findTag(`todo:${t1.id}`)).summary === 'Local later');

  // ---- 410 resync ----
  const countBefore = (await liveEvents()).length;
  const todosBefore = (await api('GET', '/todos')).body.length;
  await ctl('invalidate');
  await ctl('resetStats');
  r = await syncNow();
  calls = (await gstate()).stats.calls;
  ok('410 -> full resync ok', !r.body.result?.error && calls.filter(c => c.includes('(sync)')).length >= 1 && calls.some(c => c.includes('/events') && !c.includes('(sync)')), JSON.stringify(calls));
  ok('410 resync creates no duplicates', (await liveEvents()).length === countBefore && (await api('GET', '/todos')).body.length === todosBefore);

  // ---- 401 refresh ----
  await ctl('expire');
  await ctl('resetStats');
  await api('PATCH', `/todos/${t1.id}`, { title: 'After refresh' });
  r = await syncNow();
  calls = (await gstate()).stats.calls;
  ok('401 -> token refreshed, sync ok', calls.includes('REFRESH') && !r.body.result?.error && (await findTag(`todo:${t1.id}`)).summary === 'After refresh', JSON.stringify(r.body.result));

  // ---- rate limit backoff ----
  await ctl('ratelimit', { n: 2 });
  await api('PATCH', `/todos/${t1.id}`, { title: 'After rate limit' });
  const t0 = Date.now();
  r = await syncNow();
  ok('rate limit -> backoff + success', !r.body.result?.error && (await findTag(`todo:${t1.id}`)).summary === 'After rate limit', `${JSON.stringify(r.body.result)} ${Date.now() - t0}ms`);

  // ---- display events ----
  r = await api('GET', '/google/events?from=2030-01-01&to=2030-01-31');
  ok('display events from primary only by default', r.body.connected && r.body.events.some(e => e.title === 'Dentist') && !r.body.events.some(e => e.title === 'Family dinner') && !r.body.events.some(e => e.title === 'Gym'), JSON.stringify(r.body));
  const cals = (await api('GET', '/google/calendars')).body.calendars;
  ok('calendars list', cals.length >= 3 && cals.find(c => c.isFocusVault)?.writable && !cals.find(c => c.primary).writable);
  await api('PUT', '/google/settings', { visibleCalendars: ['me@example.com', 'family@group.calendar.google.com'] });
  r = await api('GET', '/google/events?from=2030-01-01&to=2030-01-31');
  const fam = r.body.events.find(e => e.title === 'Family dinner');
  ok('selected calendars shown', fam && fam.allDay && fam.calendarName === 'Family' && fam.color === '#e67c73' && fam.start === '2030-01-03');
  ok('bad range 400', (await api('GET', '/google/events?from=2030-01-31&to=2030-01-01')).status === 400);
  ok('existing calendar needs full access', (await api('PUT', '/google/settings', { calendarId: 'me@example.com' })).status === 403);

  // ---- toggles ----
  await api('PUT', '/google/settings', { syncNotes: false });
  await syncNow();
  ok('sync notes off removes note events', !(await liveEvents()).some(e => e.extendedProperties?.private?.focusvault?.startsWith('event:')));
  await api('PUT', '/google/settings', { syncNotes: true });
  await syncNow();
  ok('sync notes on re-adds', !!(await findTag(`event:${b1.id}`)) && (await findTag(`event:${b1.id}`)).status !== 'cancelled');

  // ---- revoked by Google -> needsReconnect, no crash ----
  await ctl('revokeAll');
  await api('PATCH', `/todos/${t1.id}`, { title: 'While revoked' });
  r = await syncNow();
  st = (await api('GET', '/google/status')).body;
  ok('revoked -> needsReconnect', st.needsReconnect === true, JSON.stringify(st.lastError));
  ok('server still alive', (await api('GET', '/health')).status === 200);

  // ---- reconnect resumes with same calendar ----
  r = await api('POST', '/google/connect', {});
  await fetch((await fetch(r.body.url, { redirect: 'manual' })).headers.get('location'));
  await sleep(300);
  r = await syncNow();
  st = (await api('GET', '/google/status')).body;
  ok('reconnect resumes + pushes pending edit', st.connected && !st.needsReconnect && (await findTag(`todo:${t1.id}`)).summary === 'While revoked', JSON.stringify(r.body.result));

  // ---- disconnect ----
  st = (await api('POST', '/google/disconnect', {})).body;
  const g = await gstate();
  ok('disconnect revokes + forgets tokens', !st.connected && g.stats.revoked.length >= 1);
  r = await api('GET', '/google/events?from=2030-01-01&to=2030-01-31');
  ok('events after disconnect', r.body.connected === false);
  ok('sync after disconnect 409', (await syncNow()).status === 409);
} catch (e) {
  console.error(e); fails++;
} finally {
  srv.kill(); fake.kill();
  const logText = fs.readFileSync(`${S}/server-test.log`, 'utf8');
  if (/error|exception/i.test(logText)) console.log('--- server log ---\n' + logText);
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
}

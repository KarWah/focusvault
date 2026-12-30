// Minimal fake of Google OAuth + Calendar v3 for testing FocusVault's sync. Usage: node fake-google.mjs <port>
import http from 'node:http';
import crypto from 'node:crypto';
const PORT = Number(process.argv[2] || 3899);
let seq = 0, epoch = 1, idn = 0, tokN = 0;
let lastT = 0;
const clock = () => { ++seq; lastT = Math.max(lastT + 1, Date.now()); return new Date(lastT).toISOString(); };
const cals = new Map();
const access = new Set();
const codes = new Map();
const refresh = new Set();
let rateLimitNext = 0;
const stats = { calls: [], revoked: [] };
function mkCal(id, summary, extra = {}) { cals.set(id, { id, summary, accessRole: 'owner', backgroundColor: '#4285f4', ...extra, events: new Map() }); return cals.get(id); }
function cal(id) { return cals.get(id); }
function putEvent(c, ev) { const e = { kind: 'calendar#event', status: 'confirmed', ...ev, updated: clock() }; e.etag = `"${seq}"`; e.seq = seq; c.events.set(e.id, e); return e; }
mkCal('me@example.com', 'me@example.com', { primary: true });
const fam = mkCal('family@group.calendar.google.com', 'Family', { accessRole: 'reader', backgroundColor: '#e67c73' });
putEvent(cal('me@example.com'), { id: 'p1', summary: 'Dentist', start: { dateTime: '2030-01-02T10:00:00+00:00' }, end: { dateTime: '2030-01-02T11:00:00+00:00' }, htmlLink: 'https://calendar.google.com/x' });
putEvent(fam, { id: 'f1', summary: 'Family dinner', start: { date: '2030-01-03' }, end: { date: '2030-01-04' } });
const pub = ({ seq: _s, ...e }) => e;
function bump(e) { e.updated = clock(); e.etag = `"${seq}"`; e.seq = seq; }
function merge(target, patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete target[k];
    else if ((k === 'start' || k === 'end') && typeof v === 'object') {
      target[k] = { ...(target[k] || {}) };
      for (const [a, b] of Object.entries(v)) { if (b === null) delete target[k][a]; else target[k][a] = b; }
    } else target[k] = v;
  }
}
const stripNulls = (o) => JSON.parse(JSON.stringify(o, (k, v) => (v === null ? undefined : v)));
const send = (res, code, body, h = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...h }); res.end(body === undefined ? '' : JSON.stringify(body)); };
const gerr = (res, code, reason, message) => send(res, code, { error: { code, message, errors: [{ reason, message }] } });
async function readBody(req) { let s = ''; for await (const c of req) s += c; return s; }

http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const raw = await readBody(req);
  const p = u.pathname;
  // ---- OAuth ----
  if (p === '/auth') {
    const code = 'code-' + crypto.randomBytes(6).toString('hex');
    codes.set(code, { challenge: u.searchParams.get('code_challenge'), redirect: u.searchParams.get('redirect_uri'), scope: u.searchParams.get('scope') });
    const loc = new URL(u.searchParams.get('redirect_uri'));
    loc.searchParams.set('code', code); loc.searchParams.set('state', u.searchParams.get('state'));
    res.writeHead(302, { Location: loc.toString() }); return res.end();
  }
  if (p === '/token') {
    const f = new URLSearchParams(raw);
    if (!f.get('client_id') || f.get('client_secret') !== 'test-secret') return send(res, 401, { error: 'invalid_client' });
    if (f.get('grant_type') === 'authorization_code') {
      const c = codes.get(f.get('code')); codes.delete(f.get('code'));
      if (!c) return send(res, 400, { error: 'invalid_grant' });
      const ch = crypto.createHash('sha256').update(f.get('code_verifier') || '').digest('base64url');
      if (ch !== c.challenge || c.redirect !== f.get('redirect_uri')) return send(res, 400, { error: 'invalid_grant', error_description: 'PKCE/redirect mismatch' });
      const at = `at-${++tokN}`, rt = `rt-${tokN}`; access.add(at); refresh.add(rt);
      return send(res, 200, { access_token: at, refresh_token: rt, expires_in: 3599, scope: c.scope, token_type: 'Bearer' });
    }
    if (f.get('grant_type') === 'refresh_token') {
      if (!refresh.has(f.get('refresh_token'))) return send(res, 400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' });
      const at = `at-${++tokN}`; access.add(at);
      stats.calls.push('REFRESH');
      return send(res, 200, { access_token: at, expires_in: 3599, token_type: 'Bearer' });
    }
    return send(res, 400, { error: 'unsupported_grant_type' });
  }
  if (p === '/revoke') { const t = new URLSearchParams(raw).get('token'); refresh.delete(t); stats.revoked.push(t); return send(res, 200, {}); }
  // ---- control ----
  if (p.startsWith('/_ctl/')) {
    const b = raw ? JSON.parse(raw) : {};
    const what = p.slice(6);
    if (what === 'state') return send(res, 200, { calendars: [...cals.values()].map(c => ({ ...c, events: [...c.events.values()].map(pub) })), stats, epoch });
    if (what === 'expire') { access.clear(); return send(res, 200, {}); }
    if (what === 'revokeAll') { access.clear(); refresh.clear(); return send(res, 200, {}); }
    if (what === 'invalidate') { epoch++; return send(res, 200, {}); }
    if (what === 'ratelimit') { rateLimitNext = b.n || 1; return send(res, 200, {}); }
    if (what === 'resetStats') { stats.calls = []; return send(res, 200, {}); }
    const c = cal(b.cal);
    if (what === 'edit') { const e = c.events.get(b.id); merge(e, b.patch); bump(e); return send(res, 200, pub(e)); }
    if (what === 'create') return send(res, 200, pub(putEvent(c, { id: `u${++idn}`, ...b.event })));
    if (what === 'delete') { const e = c.events.get(b.id); e.status = 'cancelled'; bump(e); return send(res, 200, {}); }
    return send(res, 404, {});
  }
  // ---- Calendar API ----
  if (!p.startsWith('/calendar/v3/')) return send(res, 404, {});
  const tok = (req.headers.authorization || '').replace('Bearer ', '');
  if (!access.has(tok)) return gerr(res, 401, 'authError', 'Invalid Credentials');
  stats.calls.push(`${req.method} ${p.replace('/calendar/v3', '')}${u.searchParams.get('syncToken') ? ' (sync)' : ''}`);
  if (rateLimitNext > 0) { rateLimitNext--; return gerr(res, 403, 'rateLimitExceeded', 'Rate Limit Exceeded'); }
  const parts = p.slice('/calendar/v3/'.length).split('/').map(decodeURIComponent);
  const body = raw ? JSON.parse(raw) : null;
  if (parts[0] === 'users' && parts[2] === 'calendarList') return send(res, 200, { items: [...cals.values()].map(({ events: _events, ...c }) => c) });
  if (parts[0] === 'calendars' && parts.length === 1 && req.method === 'POST') {
    const { events: _events, ...rest } = mkCal(`fv${++idn}@group.calendar.google.com`, body.summary, { backgroundColor: '#16a765' });
    return send(res, 200, rest);
  }
  const c = cal(parts[1]);
  if (!c) return gerr(res, 404, 'notFound', 'Not Found');
  if (parts.length === 2) { const { events: _events, ...rest } = c; return send(res, 200, rest); }
  if (parts[2] !== 'events') return send(res, 404, {});
  const id = parts[3];
  if (!id && req.method === 'GET') {
    const st = u.searchParams.get('syncToken');
    let list = [...c.events.values()].sort((a, b) => a.seq - b.seq);
    if (st) {
      const [, ep, s] = st.split('-');
      if (Number(ep) !== epoch) return gerr(res, 410, 'fullSyncRequired', 'Sync token is no longer valid, a full sync is required.');
      list = list.filter(e => e.seq > Number(s));
    } else {
      if (u.searchParams.get('showDeleted') !== 'true') list = list.filter(e => e.status !== 'cancelled');
      const tmin = u.searchParams.get('timeMin'), tmax = u.searchParams.get('timeMax');
      if (tmin) list = list.filter(e => new Date(e.start.dateTime || e.start.date) < new Date(tmax) && new Date(e.end.dateTime || e.end.date) > new Date(tmin));
    }
    const start = Number(u.searchParams.get('pageToken') || 0); // 3 per page to exercise paging
    const out = { items: list.slice(start, start + 3).map(pub) };
    if (start + 3 < list.length) out.nextPageToken = String(start + 3); else out.nextSyncToken = `st-${epoch}-${seq}`;
    return send(res, 200, out);
  }
  if (!id && req.method === 'POST') {
    if (c.accessRole === 'reader') return gerr(res, 403, 'forbidden', 'Forbidden');
    return send(res, 200, pub(putEvent(c, { id: `g${++idn}`, ...stripNulls(body), htmlLink: 'https://calendar.google.com/e' })));
  }
  const e = c.events.get(id);
  if (!e || e.status === 'cancelled') return gerr(res, req.method === 'DELETE' && e ? 410 : 404, e ? 'deleted' : 'notFound', 'Not Found');
  if (req.method === 'GET') return send(res, 200, pub(e));
  if (req.method === 'PATCH') { merge(e, body); bump(e); return send(res, 200, pub(e)); }
  if (req.method === 'DELETE') { e.status = 'cancelled'; bump(e); res.writeHead(204); return res.end(); }
  send(res, 405, {});
}).listen(PORT, '127.0.0.1', () => console.log('fake google on', PORT));

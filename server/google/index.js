// Google Calendar integration: routes under /api/google/* (registered via server/routes/google.js).
// See docs/API.md ("Google Calendar") and docs/GOOGLE_SETUP.md.
const crypto = require('crypto');
const { HttpError, wrap, DATE_RE, isLoopbackPeer } = require('../http');
const { EXTRA_HOSTS } = require('../config');
const { state, links } = require('./store');
const client = require('./client');
const sync = require('./sync');
const M = require('./mapping');

const SCOPES = {
  // Create/manage only the calendars this app creates + read the calendar list and events (display).
  minimal: [
    'https://www.googleapis.com/auth/calendar.app.created',
    'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    'https://www.googleapis.com/auth/calendar.events.readonly',
  ],
  // Needed only to write FocusVault items into one of your existing calendars.
  full: ['https://www.googleapis.com/auth/calendar'],
};
const CALLBACK_PATH = '/api/google/callback';
const STATE_TTL_MS = 10 * 60 * 1000;
const pending = new Map(); // state -> { verifier, redirectUri, mode, expires }

// ---------- helpers ----------
function originOf(req) {
  if (process.env.GOOGLE_REDIRECT_ORIGIN) return process.env.GOOGLE_REDIRECT_ORIGIN.replace(/\/$/, '');
  const fwdHost = isLoopbackPeer(req) && req.headers['x-forwarded-host'];
  const host = String(fwdHost || req.headers.host || 'localhost').split(',')[0].trim();
  return `${req.protocol}://${host}`;
}
const redirectUriFor = (req) => originOf(req) + CALLBACK_PATH;

function suggestedRedirectUris(req) {
  const out = new Set([redirectUriFor(req)]);
  const port = (String(req.headers.host || '').match(/:(\d+)$/) || [])[1] || '3000';
  out.add(`http://localhost:${port}${CALLBACK_PATH}`);
  out.add(`http://127.0.0.1:${port}${CALLBACK_PATH}`);
  for (const h of EXTRA_HOSTS) out.add(`https://${h}${CALLBACK_PATH}`);
  return [...out];
}

function grantedScopes() {
  return (state.get('grantedScope') || '').split(/\s+/).filter(Boolean);
}
function missingScopes() {
  const g = grantedScopes();
  if (!g.length) return [];
  if (g.includes(SCOPES.full[0])) return [];
  return SCOPES[state.get('accessMode') === 'full' ? 'full' : 'minimal'].filter(s => !g.includes(s));
}
const hasFull = () => grantedScopes().includes(SCOPES.full[0]);

// Small in-memory caches (display only; nothing about other calendars is stored in the DB).
let calCache = { at: 0, items: null };
const evCache = new Map(); // key -> { at, events }
const CAL_TTL = 5 * 60 * 1000;
const EV_TTL = 60 * 1000;
function clearCaches() { calCache = { at: 0, items: null }; evCache.clear(); }

async function calendars(force = false) {
  if (!force && calCache.items && Date.now() - calCache.at < CAL_TTL) return calCache.items;
  const items = await client.calendar.listCalendars();
  calCache = { at: Date.now(), items };
  return items;
}

function visibleCalendarIds(cals) {
  const v = state.get('visibleCalendars');
  if (Array.isArray(v)) return v;
  const primary = cals.find(c => c.primary);
  return primary ? [primary.id] : [];
}

function status(req) {
  const creds = client.credentials();
  const connected = sync.isConnected();
  const err = state.get('lastError');
  return {
    configured: !!creds,
    credentialsSource: creds?.source || null,
    clientId: creds?.clientId || null,
    hasClientSecret: !!creds?.clientSecret,
    connected,
    needsReconnect: connected && !!state.get('needsReconnect'),
    email: connected ? state.get('email') : null,
    accessMode: state.get('accessMode') === 'full' ? 'full' : 'minimal',
    fullAccessGranted: connected && hasFull(),
    grantedScopes: connected ? grantedScopes() : [],
    missingScopes: connected ? missingScopes() : [],
    calendar: state.get('calendarId')
      ? { id: state.get('calendarId'), summary: state.get('calendarSummary') || 'FocusVault', owned: !!state.get('calendarOwned') }
      : null,
    syncTasks: !!state.get('syncTasks'),
    syncNotes: !!state.get('syncNotes'),
    visibleCalendars: state.get('visibleCalendars'),
    linkedCount: links.all().length,
    lastSync: state.get('lastSync'),
    lastError: connected ? err : null,
    syncing: sync.isSyncing(),
    pollMinutes: Math.round(sync.POLL_MS / 6000) / 10,
    timeZone: M.timeZone(),
    redirectUri: redirectUriFor(req),
    redirectUris: suggestedRedirectUris(req),
    secureOrigin: /^https:|^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(originOf(req)),
  };
}

function callbackPage(ok, message, nonce) {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const payload = JSON.stringify({ type: 'focusvault-google', ok, message }).replace(/</g, '\\u003c');
  const target = `/?google=${ok ? 'connected' : 'error'}`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>FocusVault · Google Calendar</title><meta name="color-scheme" content="dark">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0d;color:#ededef;font:15px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif}
main{max-width:360px;padding:24px;text-align:center}h1{font-size:17px;font-weight:600;margin:0 0 6px}p{color:#a0a0a8;margin:0 0 18px}
a{color:#a5b0ff;text-decoration:none}</style></head><body><main>
<h1>${ok ? 'Google Calendar connected' : 'Could not connect Google Calendar'}</h1><p>${esc(message)}</p>
<a href="${target}">Back to FocusVault</a></main>
<script nonce="${nonce}">(function(){var m=${payload};try{if(window.opener&&window.opener.location.origin===location.origin){window.opener.postMessage(m,location.origin);window.close();return;}}catch(e){}
setTimeout(function(){location.replace(${JSON.stringify(target)});},${ok ? 1200 : 4000});})();</script></body></html>`;
}

// ---------- routes ----------
module.exports = function register(app) {
  app.get('/api/google/status', (req, res) => res.json(status(req)));

  app.put('/api/google/config', (req, res) => {
    if (process.env.GOOGLE_CLIENT_ID) throw new HttpError(409, 'The Google client is configured by the server environment');
    const b = req.body || {};
    if (b.clientId !== undefined) {
      const id = b.clientId === null ? '' : String(b.clientId).trim();
      if (id.length > 300 || /\s/.test(id)) throw new HttpError(400, 'Invalid client ID');
      if (id !== (state.get('clientId') || '')) {
        // Tokens belong to the old client.
        const rt = state.getSecret('refreshToken');
        if (rt) client.revoke(rt);
        state.setSecret('refreshToken', null);
        state.set('grantedScope', null);
        state.set('email', null);
        client.clearAccess();
        clearCaches();
      }
      state.set('clientId', id || null);
    }
    if (b.clientSecret !== undefined) {
      const sec = b.clientSecret === null ? '' : String(b.clientSecret).trim();
      if (sec.length > 300) throw new HttpError(400, 'Invalid client secret');
      if (sec || b.clientSecret === null) state.setSecret('clientSecret', sec || null);
    }
    res.json(status(req));
  });

  app.put('/api/google/settings', wrap(async (req, res) => {
    const b = req.body || {};
    let changed = false;
    for (const k of ['syncTasks', 'syncNotes']) {
      if (b[k] !== undefined) { state.set(k, !!b[k]); changed = true; }
    }
    if (b.visibleCalendars !== undefined) {
      if (b.visibleCalendars !== null && (!Array.isArray(b.visibleCalendars) || b.visibleCalendars.length > 100
        || b.visibleCalendars.some(x => typeof x !== 'string' || x.length > 300))) {
        throw new HttpError(400, 'Invalid visibleCalendars');
      }
      state.set('visibleCalendars', b.visibleCalendars);
      evCache.clear();
    }
    if (b.accessMode !== undefined) {
      if (!['minimal', 'full'].includes(b.accessMode)) throw new HttpError(400, 'Invalid accessMode');
      state.set('accessMode', b.accessMode);
    }
    if (b.calendarId !== undefined && b.calendarId !== state.get('calendarId')) {
      if (!sync.isConnected()) throw new HttpError(409, 'Connect Google first');
      let target = null;
      if (b.calendarId !== 'new') {
        if (!hasFull()) throw new HttpError(403, 'Writing to an existing calendar needs full calendar access (reconnect with it enabled)');
        const cal = (await calendars(true)).find(c => c.id === b.calendarId);
        if (!cal || !['owner', 'writer'].includes(cal.accessRole)) throw new HttpError(400, 'That calendar is not writable');
        target = cal;
      }
      // Move: remove FocusVault's events from the old calendar, then push everything to the new one.
      await sync.resetMapping({ deleteRemote: true });
      state.set('calendarId', target ? target.id : null);
      state.set('calendarOwned', false);
      state.set('calendarSummary', target ? (target.summaryOverride || target.summary) : null);
      if (!target) await sync.ensureCalendar();
      clearCaches();
      changed = true;
    }
    if (changed) sync.run();
    res.json(status(req));
  }));

  app.get('/api/google/calendars', wrap(async (req, res) => {
    if (!sync.isConnected()) return res.json({ calendars: [] });
    const cals = await calendars(req.query.refresh === '1').catch((e) => { throw new HttpError(502, e.message); });
    const visible = new Set(visibleCalendarIds(cals));
    const writeId = state.get('calendarId');
    res.json({
      calendars: cals.map(c => ({
        id: c.id, summary: c.summaryOverride || c.summary || c.id, color: c.backgroundColor || null,
        primary: !!c.primary, accessRole: c.accessRole,
        writable: (c.accessRole === 'owner' || c.accessRole === 'writer') && (hasFull() || c.id === writeId),
        visible: visible.has(c.id), isFocusVault: c.id === writeId,
      })),
    });
  }));

  app.post('/api/google/connect', (req, res) => {
    if (!client.credentials()) throw new HttpError(400, 'Enter your Google OAuth client ID and secret first');
    const now = Date.now();
    for (const [k, v] of pending) if (v.expires < now) pending.delete(k);
    if (pending.size > 20) pending.delete(pending.keys().next().value);
    const st = crypto.randomBytes(24).toString('base64url');
    const verifier = crypto.randomBytes(48).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const mode = state.get('accessMode') === 'full' ? 'full' : 'minimal';
    const redirectUri = redirectUriFor(req);
    pending.set(st, { verifier, redirectUri, mode, expires: now + STATE_TTL_MS });
    res.json({ url: client.authUrl({ redirectUri, state: st, codeChallenge: challenge, scope: SCOPES[mode].join(' ') }), redirectUri });
  });

  // Browser redirect from Google. Protected by the single-use, short-lived `state` (only issued
  // by POST /connect) + PKCE, so it doesn't rely on cookies.
  app.get('/api/google/callback', wrap(async (req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    // This is the only HTML page served under /api: allow its inline style and its one script.
    const nonce = crypto.randomBytes(16).toString('base64');
    res.setHeader('Content-Security-Policy', `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; frame-ancestors 'none'`);
    const page = (ok, message) => callbackPage(ok, message, nonce);
    const { code, state: st, error } = req.query;
    const p = typeof st === 'string' && pending.get(st);
    if (p) pending.delete(st);
    if (error) return res.status(400).send(page(false, error === 'access_denied' ? 'Access was not granted.' : `Google said: ${error}`));
    if (!p || p.expires < Date.now()) return res.status(400).send(page(false, 'This sign-in link expired or was already used. Start again from Settings.'));
    if (typeof code !== 'string' || !code) return res.status(400).send(page(false, 'Google did not return an authorization code.'));
    try {
      const tok = await client.exchangeCode(code, p.redirectUri, p.verifier);
      const refresh = tok.refresh_token || state.getSecret('refreshToken');
      if (!refresh) {
        return res.status(400).send(page(false, 'Google did not return a refresh token. Remove FocusVault under myaccount.google.com → Security → Third-party access, then connect again.'));
      }
      state.setSecret('refreshToken', refresh);
      state.set('grantedScope', tok.scope || SCOPES[p.mode].join(' '));
      state.set('needsReconnect', false);
      state.set('lastError', null);
      client.setAccess(tok);
      clearCaches();
      let email = null;
      try {
        const primary = (await calendars(true)).find(c => c.primary);
        email = primary?.id || null;
      } catch { /* calendar list scope not granted */ }
      state.set('email', email);
      const miss = missingScopes();
      sync.run();
      res.send(page(true, miss.length
        ? 'Connected, but some permissions were not granted. FocusVault may not be able to sync everything.'
        : `Connected${email ? ` as ${email}` : ''}. You can close this window.`));
    } catch (e) {
      res.status(400).send(page(false, e.message || 'Token exchange failed.'));
    }
  }));

  app.post('/api/google/disconnect', wrap(async (req, res) => {
    const rt = state.getSecret('refreshToken');
    if (rt) await client.revoke(rt);
    state.setSecret('refreshToken', null);
    for (const k of ['grantedScope', 'email', 'needsReconnect', 'lastError']) state.set(k, null);
    client.clearAccess();
    clearCaches();
    // The mapping and the FocusVault calendar are kept so reconnecting the same account resumes cleanly.
    res.json(status(req));
  }));

  app.post('/api/google/sync', wrap(async (req, res) => {
    if (!sync.isConnected()) throw new HttpError(409, 'Not connected to Google');
    if (state.get('needsReconnect')) throw new HttpError(409, 'Reconnect your Google account first');
    clearCaches();
    const result = await sync.run();
    res.json({ ...status(req), result });
  }));

  app.get('/api/google/events', wrap(async (req, res) => {
    const { from, to } = req.query;
    if (!DATE_RE.test(String(from || '')) || !DATE_RE.test(String(to || ''))) throw new HttpError(400, 'from and to must be YYYY-MM-DD');
    if (to < from) throw new HttpError(400, 'to must not be before from');
    if (Date.parse(to) - Date.parse(from) > 400 * 864e5) throw new HttpError(400, 'Range too large (max 400 days)');
    if (!sync.isConnected() || state.get('needsReconnect')) return res.json({ connected: false, events: [] });

    let cals;
    try { cals = await calendars(); } catch (e) { return res.json({ connected: true, events: [], error: e.message }); }
    const writeId = state.get('calendarId');
    const ids = visibleCalendarIds(cals).filter(id => id !== writeId);
    const key = `${from}|${to}|${ids.join(',')}`;
    const hit = evCache.get(key);
    if (hit && Date.now() - hit.at < EV_TTL) return res.json({ connected: true, events: hit.events });

    const timeMin = M.zonedMidnight(from).toISOString();
    const timeMax = M.zonedMidnight(M.addDays(to, 1)).toISOString();
    const out = [];
    let lastErr = null;
    await Promise.all(ids.map(async (id) => {
      const cal = cals.find(c => c.id === id) || { id, summary: id };
      try {
        let pageToken;
        let pages = 0;
        do {
          const r = await client.calendar.listEvents(id, {
            timeMin, timeMax, singleEvents: true, orderBy: 'startTime', maxResults: 250, pageToken,
          });
          for (const ev of r.items || []) if (ev.status !== 'cancelled') out.push(M.toDisplay(ev, cal));
          pageToken = r.nextPageToken;
        } while (pageToken && ++pages < 4);
      } catch (e) { lastErr = e.message; }
    }));
    out.sort((a, b) => String(a.start).localeCompare(String(b.start)));
    if (!lastErr) {
      if (evCache.size >= 30) evCache.delete(evCache.keys().next().value);
      evCache.set(key, { at: Date.now(), events: out });
    }
    res.json({ connected: true, events: out, ...(lastErr ? { error: lastErr } : {}) });
  }));

  sync.start();
};

// The only module that talks HTTP to Google: OAuth 2.0 token endpoint + Calendar API v3.
// Plain fetch, no SDK. Base URLs can be pointed at a fake server for tests:
//   GOOGLE_AUTH_URL   (default https://accounts.google.com/o/oauth2/v2/auth)
//   GOOGLE_OAUTH_BASE (default https://oauth2.googleapis.com)          -> /token, /revoke
//   GOOGLE_API_BASE   (default https://www.googleapis.com/calendar/v3)
const { state } = require('./store');

const AUTH_URL = process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const OAUTH_BASE = (process.env.GOOGLE_OAUTH_BASE || 'https://oauth2.googleapis.com').replace(/\/$/, '');
const API_BASE = (process.env.GOOGLE_API_BASE || 'https://www.googleapis.com/calendar/v3').replace(/\/$/, '');
const TIMEOUT_MS = 20000;

class GoogleError extends Error {
  constructor(status, message, reason) { super(message); this.status = status; this.reason = reason; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- credentials ----------
function credentials() {
  const envId = process.env.GOOGLE_CLIENT_ID;
  if (envId) return { clientId: envId, clientSecret: process.env.GOOGLE_CLIENT_SECRET || null, source: 'env' };
  const clientId = state.get('clientId');
  return clientId ? { clientId, clientSecret: state.getSecret('clientSecret'), source: 'settings' } : null;
}

// ---------- OAuth ----------
function authUrl({ redirectUri, state: st, codeChallenge, scope }) {
  const { clientId } = credentials();
  const p = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope,
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true',
    state: st, code_challenge: codeChallenge, code_challenge_method: 'S256',
  });
  return `${AUTH_URL}?${p}`;
}

async function tokenRequest(params) {
  const c = credentials();
  if (!c) throw new GoogleError(400, 'Google client is not configured');
  const body = new URLSearchParams({ client_id: c.clientId, ...(c.clientSecret ? { client_secret: c.clientSecret } : {}), ...params });
  let res;
  try {
    res = await fetch(`${OAUTH_BASE}/token`, {
      method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new GoogleError(0, `Cannot reach Google: ${e.message}`, 'network');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new GoogleError(res.status, data.error_description || data.error || `Token request failed (${res.status})`, data.error);
  return data;
}

const exchangeCode = (code, redirectUri, codeVerifier) =>
  tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: codeVerifier });

let access = { token: null, expires: 0 };
let refreshing = null;

function setAccess(tok) {
  access = { token: tok.access_token, expires: Date.now() + (Number(tok.expires_in) || 3600) * 1000 - 60000 };
}
function clearAccess() { access = { token: null, expires: 0 }; }

async function accessToken(force = false) {
  if (!force && access.token && Date.now() < access.expires) return access.token;
  if (!refreshing) {
    refreshing = (async () => {
      const rt = state.getSecret('refreshToken');
      if (!rt) throw new GoogleError(401, 'Not connected to Google', 'not_connected');
      try {
        const tok = await tokenRequest({ grant_type: 'refresh_token', refresh_token: rt });
        setAccess(tok);
        if (tok.refresh_token) state.setSecret('refreshToken', tok.refresh_token);
        return access.token;
      } catch (e) {
        if (e.reason === 'invalid_grant' || e.status === 400 || e.status === 401) {
          state.set('needsReconnect', true);
          e.reason = 'invalid_grant';
          e.message = 'Google access was revoked or expired. Reconnect your Google account.';
        }
        throw e;
      }
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

async function revoke(token) {
  try {
    await fetch(`${OAUTH_BASE}/revoke`, {
      method: 'POST', body: new URLSearchParams({ token }),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch { /* best effort */ }
}

// ---------- Calendar API ----------
const RETRYABLE_REASONS = ['rateLimitExceeded', 'userRateLimitExceeded', 'quotaExceeded', 'backendError'];

/**
 * Authorized JSON request with: 401 -> refresh once, 429/403-rate-limit/5xx/network -> exponential
 * backoff (4 attempts). Throws GoogleError { status, reason } (status 0 = network).
 */
async function api(method, path, { query, body, retries = 4 } = {}) {
  const url = new URL(API_BASE + path);
  for (const [k, v] of Object.entries(query || {})) {
    if (v === undefined || v === null) continue;
    for (const one of [].concat(v)) url.searchParams.append(k, String(one));
  }
  let refreshed = false;
  for (let attempt = 0; ; attempt++) {
    const token = await accessToken();
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      if (attempt < Math.min(retries, 2)) { await sleep(backoff(attempt)); continue; }
      throw new GoogleError(0, `Cannot reach Google: ${e.message}`, 'network');
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (res.ok) return data;

    const reason = data?.error?.errors?.[0]?.reason || data?.error?.status;
    const message = data?.error?.message || `Google API error ${res.status}`;
    if (res.status === 401 && !refreshed) {
      refreshed = true;
      clearAccess();
      await accessToken(true);
      attempt--; // a refresh isn't a backoff attempt
      continue;
    }
    const retryable = res.status === 429 || res.status >= 500 || (res.status === 403 && RETRYABLE_REASONS.includes(reason));
    if (retryable && attempt < retries) {
      const ra = Number(res.headers.get('retry-after'));
      await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 30000) : backoff(attempt));
      continue;
    }
    throw new GoogleError(res.status, message, reason);
  }
}
const backoff = (attempt) => Math.min(1000 * 2 ** attempt, 16000) + Math.floor(Math.random() * 500);

const enc = encodeURIComponent;
const calendar = {
  listCalendars: async () => {
    const items = [];
    let pageToken;
    do {
      const r = await api('GET', '/users/me/calendarList', { query: { maxResults: 250, pageToken } });
      items.push(...(r.items || []));
      pageToken = r.nextPageToken;
    } while (pageToken);
    return items;
  },
  getCalendar: (id) => api('GET', `/calendars/${enc(id)}`),
  createCalendar: (body) => api('POST', '/calendars', { body }),
  listEvents: (calId, query) => api('GET', `/calendars/${enc(calId)}/events`, { query }),
  insertEvent: (calId, body) => api('POST', `/calendars/${enc(calId)}/events`, { body }),
  patchEvent: (calId, id, body) => api('PATCH', `/calendars/${enc(calId)}/events/${enc(id)}`, { body }),
  deleteEvent: (calId, id) => api('DELETE', `/calendars/${enc(calId)}/events/${enc(id)}`),
};

module.exports = {
  GoogleError, credentials, authUrl, exchangeCode, setAccess, clearAccess, accessToken, revoke, calendar,
};

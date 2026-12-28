// Vault password, sessions and brute-force throttling.
//
// The master key lives in memory only while at least one session is open. Locking the
// last session wipes it. Password / key derivation is unchanged from v1 so existing
// vaults keep working: verify hash = PBKDF2-SHA512(100k, 64B), key = PBKDF2-SHA256(100k, 32B).
const crypto = require('crypto');
const { promisify } = require('util');
const { getSetting, setSetting } = require('./db');
const { SESSION_IDLE_MS } = require('./config');

const pbkdf2 = promisify(crypto.pbkdf2);
const ITER = 100000;
const COOKIE = 'fv_session';

let masterKey = null;
const sessions = new Map(); // token -> { lastSeen, hiddenUnlocked }

const hashSecret = async (secret, salt) => (await pbkdf2(String(secret), salt, ITER, 64, 'sha512')).toString('hex');
const deriveKey = (password, salt) => pbkdf2(String(password), salt, ITER, 32, 'sha256');

function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

// ---- throttling: global per kind (only the owner's devices can reach the server) ----
const throttles = { password: { fails: 0, until: 0 }, pin: { fails: 0, until: 0 } };
function checkThrottle(kind) {
  const t = throttles[kind];
  const wait = t.until - Date.now();
  return wait > 0 ? Math.ceil(wait / 1000) : 0;
}
function recordFailure(kind) {
  const t = throttles[kind];
  t.fails++;
  if (t.fails >= 5) t.until = Date.now() + Math.min(5000 * 2 ** (t.fails - 5), 15 * 60 * 1000);
}
const recordSuccess = (kind) => { throttles[kind].fails = 0; throttles[kind].until = 0; };

// ---- sessions ----
function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function sessionFor(req) {
  const token = parseCookies(req)[COOKIE];
  const s = token && sessions.get(token);
  if (!s || !masterKey) return null;
  if (Date.now() - s.lastSeen > SESSION_IDLE_MS) {
    endSession(token);
    return null;
  }
  s.lastSeen = Date.now();
  return { token, ...s, data: s };
}

function startSession(req, res) {
  const token = crypto.randomBytes(32).toString('base64url');
  sessions.set(token, { lastSeen: Date.now(), hiddenUnlocked: false });
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'strict', path: '/',
    secure: req.secure, // true behind `tailscale serve` (https), false on http://127.0.0.1
  });
}

function endSession(token) {
  sessions.delete(token);
  if (sessions.size === 0) wipeKey();
}

function wipeKey() {
  if (masterKey) masterKey.fill(0);
  masterKey = null;
}

setInterval(() => {
  for (const [token, s] of sessions) if (Date.now() - s.lastSeen > SESSION_IDLE_MS) endSession(token);
}, 5 * 60 * 1000).unref();

// ---- public API ----
const isSetUp = () => !!getSetting('passwordHash');

async function setup(password) {
  if (isSetUp()) throw Object.assign(new Error('Vault is already set up'), { status: 409 });
  if (typeof password !== 'string' || password.length < 8) {
    throw Object.assign(new Error('Password must be at least 8 characters'), { status: 400 });
  }
  const salt = crypto.randomBytes(16).toString('hex');
  setSetting('salt', salt);
  setSetting('passwordHash', await hashSecret(password, salt));
  masterKey = await deriveKey(password, salt);
}

async function unlock(password) {
  const wait = checkThrottle('password');
  if (wait) throw Object.assign(new Error(`Too many attempts. Try again in ${wait}s`), { status: 429, retryAfter: wait });
  const salt = getSetting('salt');
  const ok = typeof password === 'string' && password.length > 0
    && safeEqualHex(await hashSecret(password, salt), getSetting('passwordHash'));
  if (!ok) {
    recordFailure('password');
    throw Object.assign(new Error('Wrong password'), { status: 401 });
  }
  recordSuccess('password');
  if (!masterKey) masterKey = await deriveKey(password, salt);
}

const hasPin = () => !!getSetting('hiddenPinHash');

async function setPin(pin) {
  if (!/^\d{4}$/.test(String(pin))) throw Object.assign(new Error('PIN must be 4 digits'), { status: 400 });
  setSetting('hiddenPinHash', await hashSecret(pin, getSetting('salt')));
}

async function verifyPin(pin) {
  const wait = checkThrottle('pin');
  if (wait) throw Object.assign(new Error(`Too many attempts. Try again in ${wait}s`), { status: 429, retryAfter: wait });
  const ok = hasPin() && safeEqualHex(await hashSecret(String(pin), getSetting('salt')), getSetting('hiddenPinHash'));
  if (!ok) {
    recordFailure('pin');
    throw Object.assign(new Error('Wrong PIN'), { status: 401 });
  }
  recordSuccess('pin');
}

module.exports = {
  isSetUp, setup, unlock, hasPin, setPin, verifyPin,
  sessionFor, startSession, endSession,
  getKey: () => masterKey,
  COOKIE,
};

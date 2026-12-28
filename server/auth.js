// Vault password, sessions and brute-force throttling.
//
// Key hierarchy:
//   data key (32 random bytes) -- encrypts every blob (via per-blob HKDF, see blobstore.js)
//   password -> scrypt -> key-encryption key -> AES-256-GCM-wraps the data key ("keyWrap" setting)
// Changing the password only re-wraps the data key; no file is re-encrypted. A wrong password
// fails the GCM tag check, so no separate password hash is stored.
// Vaults created before key wrapping used data key = PBKDF2-SHA256(password, salt, 100k) and a
// PBKDF2-SHA512 verifier; on the first successful unlock that key is wrapped and the verifier
// deleted, so old files stay readable.
// The data key lives in memory only while at least one session is open; locking the last
// session wipes it.
const crypto = require('crypto');
const { promisify } = require('util');
const { getSetting, setSetting, deleteSetting } = require('./db');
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
const throttles = { password: { fails: 0, until: 0 }, pin: { fails: 0, until: 0 }, app: { fails: 0, until: 0 } };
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

// ---- key wrapping ----
const SCRYPT = { N: 2 ** 16, r: 8, p: 1, maxmem: 160 * 1024 * 1024 }; // ~64 MB, ~0.2 s
const scrypt = (password, salt, opts = SCRYPT) => new Promise((resolve, reject) =>
  crypto.scrypt(String(password).normalize('NFC'), salt, 32, opts, (e, k) => (e ? reject(e) : resolve(k))));

async function wrapKey(password, dataKey) {
  const salt = crypto.randomBytes(16);
  const kek = await scrypt(password, salt);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', kek, iv);
  c.setAAD(Buffer.from('fv-keywrap-v1'));
  const ct = Buffer.concat([c.update(dataKey), c.final()]);
  kek.fill(0);
  return { v: 1, kdf: 'scrypt', N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p,
    salt: salt.toString('hex'), iv: iv.toString('hex'), ct: ct.toString('hex'), tag: c.getAuthTag().toString('hex') };
}

// Returns the data key, or null if the password is wrong.
async function unwrapKey(password, w) {
  const kek = await scrypt(password, Buffer.from(w.salt, 'hex'), { N: w.N, r: w.r, p: w.p, maxmem: SCRYPT.maxmem * 2 });
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', kek, Buffer.from(w.iv, 'hex'));
    d.setAAD(Buffer.from('fv-keywrap-v1'));
    d.setAuthTag(Buffer.from(w.tag, 'hex'));
    return Buffer.concat([d.update(Buffer.from(w.ct, 'hex')), d.final()]);
  } catch {
    return null;
  } finally {
    kek.fill(0);
  }
}

// Verify a password and return the data key (null if wrong). Upgrades legacy vaults.
async function checkPassword(password) {
  if (typeof password !== 'string' || !password) return null;
  const w = getSetting('keyWrap');
  if (w) return unwrapKey(password, w);
  const salt = getSetting('salt');
  if (!getSetting('passwordHash') || !safeEqualHex(await hashSecret(password, salt), getSetting('passwordHash'))) return null;
  const key = await deriveKey(password, salt);
  setSetting('keyWrap', await wrapKey(password, key));
  deleteSetting('passwordHash');
  console.log('vault upgraded to wrapped-key format');
  return key;
}

// ---- public API ----
const isSetUp = () => !!(getSetting('keyWrap') || getSetting('passwordHash'));

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw Object.assign(new Error('Password must be at least 8 characters'), { status: 400 });
  }
}

async function setup(password) {
  if (isSetUp()) throw Object.assign(new Error('Vault is already set up'), { status: 409 });
  validatePassword(password);
  // `salt` is still used for the private-files PIN hash.
  if (!getSetting('salt')) setSetting('salt', crypto.randomBytes(16).toString('hex'));
  const key = crypto.randomBytes(32);
  setSetting('keyWrap', await wrapKey(password, key));
  masterKey = key;
}

async function unlock(password) {
  const wait = checkThrottle('password');
  if (wait) throw Object.assign(new Error(`Too many attempts. Try again in ${wait}s`), { status: 429, retryAfter: wait });
  const key = await checkPassword(password);
  if (!key) {
    recordFailure('password');
    throw Object.assign(new Error('Wrong password'), { status: 401 });
  }
  recordSuccess('password');
  if (masterKey) key.fill(0); else masterKey = key;
}

// Re-wrap the data key under a new password and sign out every other session.
async function changePassword(currentToken, oldPassword, newPassword) {
  validatePassword(newPassword);
  const wait = checkThrottle('password');
  if (wait) throw Object.assign(new Error(`Too many attempts. Try again in ${wait}s`), { status: 429, retryAfter: wait });
  const key = await checkPassword(oldPassword);
  if (!key) {
    recordFailure('password');
    throw Object.assign(new Error('Current password is wrong'), { status: 401 });
  }
  recordSuccess('password');
  setSetting('keyWrap', await wrapKey(newPassword, key));
  key.fill(0);
  for (const token of [...sessions.keys()]) if (token !== currentToken) sessions.delete(token);
}

const hasPin = () => !!getSetting('hiddenPinHash');

async function setPin(pin) {
  if (!/^\d{4}$/.test(String(pin))) throw Object.assign(new Error('PIN must be 4 digits'), { status: 400 });
  if (!getSetting('salt')) setSetting('salt', crypto.randomBytes(16).toString('hex'));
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
  isSetUp, setup, unlock, changePassword, hasPin, setPin, verifyPin,
  scrypt, checkThrottle, recordFailure, recordSuccess, safeEqualHex, parseCookies,
  sessionFor, startSession, endSession,
  getKey: () => masterKey,
  COOKIE,
};

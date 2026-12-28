// App login for public (internet-hosted) mode. One account; sessions persist in the DB so
// restarts/redeploys don't log you out. Separate from the vault password on purpose.
const crypto = require('crypto');
const { db, getSetting, setSetting } = require('./db');
const auth = require('./auth');
const { APP_SESSION_DAYS } = require('./config');

const COOKIE = 'fv_app';
db.exec(`CREATE TABLE IF NOT EXISTS app_sessions (
  tokenHash TEXT PRIMARY KEY, createdAt TEXT, expiresAt INTEGER, userAgent TEXT
)`);

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const isSetUp = () => !!getSetting('appAccount');

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const h = await auth.scrypt(password, salt);
  return { salt: salt.toString('hex'), hash: h.toString('hex') };
}

function err(status, message, extra) { return Object.assign(new Error(message), { status, ...extra }); }

function validate(username, password) {
  if (typeof username !== 'string' || !/^[\w.@-]{2,64}$/.test(username.trim())) throw err(400, 'Username: 2–64 letters, digits, . _ - @');
  if (typeof password !== 'string' || password.length < 10) throw err(400, 'Password must be at least 10 characters');
}

async function setup(username, password) {
  if (isSetUp()) throw err(409, 'Account already exists');
  validate(username, password);
  setSetting('appAccount', { username: username.trim().toLowerCase(), ...(await hashPassword(password)) });
}

async function login(username, password) {
  const wait = auth.checkThrottle('app');
  if (wait) throw err(429, `Too many attempts. Try again in ${wait}s`, { retryAfter: wait });
  const acct = getSetting('appAccount');
  let ok = false;
  if (acct && typeof password === 'string' && typeof username === 'string') {
    const h = (await auth.scrypt(password, Buffer.from(acct.salt, 'hex'))).toString('hex');
    ok = auth.safeEqualHex(h, acct.hash) && username.trim().toLowerCase() === acct.username;
  }
  if (!ok) {
    auth.recordFailure('app');
    throw err(401, 'Wrong username or password');
  }
  auth.recordSuccess('app');
}

function startSession(req, res) {
  const token = crypto.randomBytes(32).toString('base64url');
  const maxAge = APP_SESSION_DAYS * 864e5;
  db.prepare('INSERT INTO app_sessions VALUES (?, ?, ?, ?)').run(
    sha256(token), new Date().toISOString(), Date.now() + maxAge, String(req.headers['user-agent'] || '').slice(0, 200));
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/', maxAge });
}

function sessionValid(req) {
  const token = auth.parseCookies(req)[COOKIE];
  if (!token) return false;
  const row = db.prepare('SELECT expiresAt FROM app_sessions WHERE tokenHash = ?').get(sha256(token));
  if (!row) return false;
  if (row.expiresAt < Date.now()) {
    db.prepare('DELETE FROM app_sessions WHERE tokenHash = ?').run(sha256(token));
    return false;
  }
  return true;
}

function endSession(req, res) {
  const token = auth.parseCookies(req)[COOKIE];
  if (token) db.prepare('DELETE FROM app_sessions WHERE tokenHash = ?').run(sha256(token));
  res.clearCookie(COOKIE, { path: '/' });
}

setInterval(() => db.prepare('DELETE FROM app_sessions WHERE expiresAt < ?').run(Date.now()), 6 * 3600e3).unref();

module.exports = { isSetUp, setup, login, startSession, sessionValid, endSession };

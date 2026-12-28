// Shared HTTP helpers and middleware.
const auth = require('./auth');

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; Object.assign(this, extra); }
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const intId = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Invalid id');
  return n;
};
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const CATEGORIES = ['work', 'personal', 'shopping', 'health', 'other'];
const EVENT_TYPES = ['note', 'birthday', 'deadline'];

function str(v, field, { max = 2000, required = false, allowNull = true } = {}) {
  if (v === undefined) { if (required) throw new HttpError(400, `${field} is required`); return undefined; }
  if (v === null || v === '') { if (required || !allowNull) throw new HttpError(400, `${field} is required`); return null; }
  if (typeof v !== 'string') throw new HttpError(400, `${field} must be text`);
  const s = v.trim();
  if (required && !s) throw new HttpError(400, `${field} is required`);
  return s.slice(0, max);
}
function pattern(v, field, re) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (typeof v !== 'string' || !re.test(v)) throw new HttpError(400, `Invalid ${field}`);
  return v;
}
function oneOf(v, field, list) {
  if (v === undefined) return undefined;
  if (!list.includes(v)) throw new HttpError(400, `Invalid ${field}`);
  return v;
}
const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

// A request is "local" when it comes straight from this machine, not proxied by tailscale serve.
function isLocal(req) {
  if (require('./config').PUBLIC) return false;
  const ra = req.socket.remoteAddress || '';
  const loopback = ra === '127.0.0.1' || ra === '::1' || ra === '::ffff:127.0.0.1';
  return loopback && !req.headers['x-forwarded-for'] && !req.headers['tailscale-user-login'];
}

function isLoopbackPeer(req) {
  const ra = req.socket.remoteAddress || '';
  return ra === '127.0.0.1' || ra === '::1' || ra === '::ffff:127.0.0.1';
}

// Vault endpoints need an unlocked session.
function requireSession(req, res, next) {
  const s = auth.sessionFor(req);
  if (!s) return res.status(401).json({ error: 'Vault is locked' });
  req.session = s;
  req.key = auth.getKey();
  next();
}
const requireLocal = (req, res, next) => (isLocal(req) ? next() : res.status(403).json({ error: 'Only available on this PC' }));
module.exports = {
  HttpError, wrap, intId, DATE_RE, TIME_RE, PRIORITIES, CATEGORIES, EVENT_TYPES,
  str, pattern, oneOf, compact, isLocal, isLoopbackPeer, requireSession, requireLocal,
};

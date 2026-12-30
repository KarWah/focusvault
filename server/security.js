// HTTP security middleware: Host allowlist, response headers (incl. Content-Security-Policy)
// and cross-site request (CSRF) blocking.
const config = require('./config');

// Host allowlist: blocks DNS-rebinding attacks from web pages opened in a local browser.
// req.hostname honours X-Forwarded-Host only from trusted proxies.
function hostAllowlist(req, res, next) {
  const host = String(req.hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  const loopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  const ok = loopback || config.EXTRA_HOSTS.includes(host) || (!config.PUBLIC && host.endsWith('.ts.net'));
  if (!ok) return res.status(421).json({ error: 'Host not allowed' });
  next();
}

// The UI: scripts only from our own origin. Styles allow 'unsafe-inline' because style-loader
// injects <style> tags at runtime. blob:/data: cover thumbnails, media and bundled fonts;
// 'wasm-unsafe-eval' lets pdf.js run its WebAssembly image decoders.
const UI_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

// API responses are data (JSON, decrypted vault files), never a page: if one is opened directly
// in a tab, nothing in it may run.
const API_CSP = "default-src 'none'; frame-ancestors 'none'; sandbox";

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups'); // the Google sign-in popup posts back
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Content-Security-Policy', req.path.startsWith('/api/') ? API_CSP : UI_CSP);
  next();
}

// CSRF: todos, events and notification settings need no login in private mode, so a plain HTML
// form on any website could otherwise POST to them through the user's browser. Browsers mark
// every request with Sec-Fetch-Site; anything but same-origin is refused for state-changing
// methods. Browsers too old for that header still send Origin on cross-origin POSTs. Requests
// with neither come from non-browser clients (curl, scripts), which CSRF cannot use.
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
function sameOriginOnly(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  const site = req.get('sec-fetch-site');
  const origin = req.get('origin');
  let ok;
  if (site) ok = site === 'same-origin';
  else if (origin) {
    try { ok = new URL(origin).host === req.get('host'); } catch { ok = false; }
  } else ok = true;
  if (!ok) return res.status(403).json({ error: 'Cross-site request blocked' });
  next();
}

module.exports = { hostAllowlist, securityHeaders, sameOriginOnly, UI_CSP, API_CSP };

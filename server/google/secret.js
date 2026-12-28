// Encryption at rest for Google credentials (refresh token, client secret).
// The vault master key is only in memory while the vault is unlocked, so it can't be used for
// background sync. Instead a random per-install server secret lives in <DATA_DIR>/server-secret
// (created 0600 on first use) and an AES-256-GCM key is derived from it with HKDF.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config');

const SECRET_PATH = path.join(DATA_DIR, 'server-secret');
let key = null;

function loadSecret() {
  try {
    const fd = fs.openSync(SECRET_PATH, 'wx', 0o600);
    fs.writeSync(fd, crypto.randomBytes(32).toString('base64') + '\n');
    fs.closeSync(fd);
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
  }
  const raw = fs.readFileSync(SECRET_PATH);
  if (raw.length < 16) throw new Error(`${SECRET_PATH} is too short`);
  return raw;
}

function getKey() {
  if (!key) key = Buffer.from(crypto.hkdfSync('sha256', loadSecret(), Buffer.alloc(0), 'focusvault/google-credentials/v1', 32));
  return key;
}

function encrypt(text) {
  if (text == null) return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}

function decrypt(blob) {
  if (!blob) return null;
  try {
    const [v, iv, tag, ct] = String(blob).split(':');
    if (v !== 'v1') return null;
    const d = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
  } catch {
    return null; // secret file replaced / data tampered: treat as missing
  }
}

module.exports = { encrypt, decrypt, SECRET_PATH };

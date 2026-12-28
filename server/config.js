const path = require('path');
const os = require('os');

const DATA_DIR = process.env.FOCUSVAULT_DATA_DIR
  || path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'focusvault');

module.exports = {
  PORT: Number(process.env.PORT) || 3000,
  // Public mode: hosted on the internet. Everything requires an app login (see appauth.js).
  PUBLIC: process.env.FOCUSVAULT_PUBLIC === '1',
  HOST: process.env.FOCUSVAULT_HOST || (process.env.FOCUSVAULT_PUBLIC === '1' ? '0.0.0.0' : '127.0.0.1'),
  // Express "trust proxy" value: 'loopback' (tailscale serve), or e.g. 'uniquelocal' behind a
  // reverse proxy container, or a hop count. https detection and client IPs depend on it.
  TRUST_PROXY: process.env.FOCUSVAULT_TRUST_PROXY || 'loopback',
  APP_SESSION_DAYS: 30,
  DATA_DIR,
  DB_PATH: path.join(DATA_DIR, 'vault.sqlite'),
  BLOB_DIR: path.join(DATA_DIR, 'vault_blobs'),
  // Uploads are staged on disk inside the data dir, never in /tmp (tmpfs = RAM on this machine).
  UPLOAD_DIR: path.join(DATA_DIR, 'uploads-tmp'),
  DIST_DIR: process.env.FOCUSVAULT_DIST_DIR || path.join(__dirname, '..', 'dist'),
  SESSION_IDLE_MS: 12 * 60 * 60 * 1000,
  MAX_UPLOAD_BYTES: 4 * 1024 * 1024 * 1024,
  // Extra Host header values allowed besides localhost and *.ts.net (comma separated).
  EXTRA_HOSTS: (process.env.FOCUSVAULT_ALLOWED_HOSTS || '').split(',').map(s => s.trim()).filter(Boolean),
};

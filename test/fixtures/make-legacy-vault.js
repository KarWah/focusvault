#!/usr/bin/env node
// Build a scratch data dir in the OLD (v1) vault format, exactly as the original Electron app
// wrote it: PBKDF2 password hash, whole-file AES-GCM blob, base64 thumbnail in the DB.
// Usage: node test/fixtures/make-legacy-vault.js <dataDir>   (vault password: "correct horse")
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const { DatabaseSync } = require('node:sqlite');
const dir = process.argv[2];
if (!dir) { console.error('usage: make-legacy-vault.js <dataDir>'); process.exit(1); }
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(path.join(dir, 'vault_blobs'), { recursive: true });
const db = new DatabaseSync(path.join(dir, 'vault.sqlite'));
db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE files (id TEXT PRIMARY KEY, name TEXT NOT NULL, mimeType TEXT, size INTEGER, thumbnail TEXT, createdAt TEXT, storagePath TEXT, hidden INTEGER DEFAULT 0);
CREATE TABLE todos (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, description TEXT, completed INTEGER DEFAULT 0, priority TEXT, dueDate TEXT, dueTime TEXT, createdAt TEXT);
CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, date TEXT, type TEXT, notify INTEGER DEFAULT 0, createdAt TEXT);`);
const pw = 'correct horse', salt = crypto.randomBytes(16).toString('hex');
const set = (k, v) => db.prepare('INSERT INTO settings VALUES (?,?)').run(k, JSON.stringify(v));
set('salt', salt);
set('passwordHash', crypto.pbkdf2Sync(pw, salt, 100000, 64, 'sha512').toString('hex'));
const key = crypto.pbkdf2Sync(pw, salt, 100000, 32, 'sha256');
const plain = crypto.randomBytes(1_000_003);
fs.writeFileSync(path.join(dir, 'plain.bin'), plain);
const iv = crypto.randomBytes(16), c = crypto.createCipheriv('aes-256-gcm', key, iv);
fs.writeFileSync(path.join(dir, 'vault_blobs', 'abc.enc'), Buffer.concat([c.update(plain), c.final()]));
db.prepare('INSERT INTO files VALUES (?,?,?,?,?,?,?,?)').run('abc', 'legacy.bin', 'application/octet-stream', plain.length,
  'data:image/png;base64,' + Buffer.from('fakepng').toString('base64'), new Date().toISOString(),
  JSON.stringify({ path: 'abc.enc', iv: iv.toString('hex'), authTag: c.getAuthTag().toString('hex') }), 0);
console.log(`legacy vault created in ${dir} (password: "${pw}")`);

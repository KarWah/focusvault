// Vault file operations: import, read, delete, legacy migration.
const crypto = require('crypto');
const fsp = require('fs/promises');
const path = require('path');
const store = require('./blobstore');
const { files, stickers, getSetting, setSetting } = require('./db');
const { UPLOAD_DIR } = require('./config');
const { mimeFromName, makeThumbnail } = require('./media');

// Control characters and path separators are not allowed in stored file names.
// eslint-disable-next-line no-control-regex
const cleanName = (name) => String(name || 'file').replace(/[\u0000-\u001f/\\]/g, '_').slice(0, 255) || 'file';

// Encrypt a plaintext file that is already on disk. The source is not modified.
async function importFromPath(key, srcPath, originalName, { asset = false } = {}) {
  const st = await fsp.stat(srcPath);
  if (!st.isFile()) throw new Error('Not a regular file');
  const id = crypto.randomUUID();
  const name = cleanName(originalName || path.basename(srcPath));
  const mimeType = mimeFromName(name);

  await store.writeFromFile(key, store.contentName(id), srcPath);
  let thumbMime = null;
  try {
    const thumb = await makeThumbnail(srcPath, mimeType);
    if (thumb) {
      await store.writeBuffer(key, store.thumbName(id), thumb.buffer);
      thumbMime = thumb.mime;
    }
  } catch (e) {
    console.warn(`thumbnail failed for ${name}: ${e.message}`);
  }
  return files.create({ id, name, mimeType, size: st.size, createdAt: new Date().toISOString(), thumbMime, asset });
}

// Same, from bytes in memory (only used for small legacy theme images).
async function importFromBuffer(key, buf, name, opts) {
  const tmp = path.join(UPLOAD_DIR, crypto.randomUUID());
  await fsp.writeFile(tmp, buf, { mode: 0o600 });
  try { return await importFromPath(key, tmp, name, opts); } finally { await fsp.rm(tmp, { force: true }); }
}

// Files currently used by the theme (background + stickers).
function themeFileIds() {
  const ids = new Set(stickers.fileIds());
  const bg = getSetting('vaultTheme', {})?.background;
  if (bg?.fileId) ids.add(bg.fileId);
  return ids;
}

async function removeFile(id) {
  const row = files.getRow(id);
  if (!row) return false;
  await store.remove(store.contentName(id));
  await store.remove(store.thumbName(id));
  if (row.storagePath) {
    try { await store.remove(JSON.parse(row.storagePath).path); } catch { /* legacy path missing */ }
  }
  files.remove(id);
  stickers.removeByFile(id);
  const theme = getSetting('vaultTheme', null);
  if (theme?.background?.fileId === id) setSetting('vaultTheme', { ...theme, background: null });
  return true;
}

// ---- legacy migration (v1 whole-file GCM + base64 thumbnail in the DB) ----
let migrating = null;
const migratingIds = new Map();

async function migrateOne(key, row) {
  if (migratingIds.has(row.id)) return migratingIds.get(row.id);
  const p = (async () => {
    const meta = JSON.parse(row.storagePath);
    const oldPath = await store.migrateLegacy(key, row.id, meta, row.size);
    files.markMigrated(row.id);
    await store.remove(path.basename(oldPath));
  })().finally(() => migratingIds.delete(row.id));
  migratingIds.set(row.id, p);
  return p;
}

async function migrateThumb(key, id) {
  const dataUrl = files.legacyThumb(id);
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(dataUrl || '');
  if (!m) { files.setThumb(id, null); return; }
  await store.writeBuffer(key, store.thumbName(id), Buffer.from(m[2], 'base64'));
  files.setThumb(id, m[1] === 'image/gif' ? 'image/gif' : m[1]);
}

// Make sure a file can be served from v2 storage (migrates on demand).
async function ensureV2(key, id) {
  const row = files.getRow(id);
  if (!row) return null;
  if (row.format !== 2) await migrateOne(key, row);
  return files.get(id);
}

function migrateAllInBackground(getKey) {
  if (migrating) return migrating;
  migrating = (async () => {
    let done = 0;
    for (const row of files.legacyRows()) {
      const key = getKey();
      if (!key) break; // vault was locked meanwhile; resume next unlock
      try { await migrateOne(key, row); done++; } catch (e) { console.error(`migration failed for ${row.id} (${row.name}): ${e.message}`); }
    }
    for (const id of files.legacyThumbIds()) {
      const key = getKey();
      if (!key) break;
      try { await migrateThumb(key, id); } catch (e) { console.error(`thumb migration failed for ${id}: ${e.message}`); }
    }
    if (done) console.log(`migrated ${done} file(s) to chunked encryption`);
    const key = getKey();
    if (key) await migrateLegacyTheme(key).catch((e) => console.error(`theme migration failed: ${e.message}`));
  })().finally(() => { migrating = null; });
  return migrating;
}

// Old themes stored the background and stickers as data URLs in the DB. Move them into the
// vault as theme assets so everything is referenced by fileId (and encrypted at rest).
function decodeDataUrl(u) {
  const m = /^data:(image\/(png|jpeg|webp|gif));base64,(.*)$/s.exec(u || '');
  return m ? { mime: m[1], ext: m[2] === 'jpeg' ? 'jpg' : m[2], buf: Buffer.from(m[3], 'base64') } : null;
}
async function migrateLegacyTheme(key) {
  const theme = getSetting('vaultTheme', null);
  if (theme?.backgroundImage && !theme.background) {
    const d = decodeDataUrl(theme.backgroundImage);
    let background = null;
    if (d) {
      const meta = await importFromBuffer(key, d.buf, `background.${d.ext}`, { asset: true });
      const fit = theme.backgroundSize === 'contain' ? 'contain' : 'cover';
      background = { fileId: meta.id, mimeType: meta.mimeType, fit, position: theme.backgroundPosition || 'center center', dim: 0, blur: 0 };
    }
    setSetting('vaultTheme', { ...theme, background, backgroundImage: null });
  }
  for (const st of stickers.legacy()) {
    const d = decodeDataUrl(st.imageData);
    if (!d) continue;
    const meta = await importFromBuffer(key, d.buf, `sticker.${d.ext}`, { asset: true });
    stickers.setFile(st.id, meta.id, meta.mimeType);
  }
}

module.exports = { importFromPath, removeFile, ensureV2, migrateAllInBackground, cleanName, themeFileIds };

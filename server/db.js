// SQLite access via the built-in node:sqlite (no native module to rebuild).
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const { DB_PATH, DATA_DIR } = require('./config');
const bus = require('./bus');
const emit = (kind, action, id, item, source = 'local') => bus.emit('change', { kind, action, id, item, source });

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, mimeType TEXT, size INTEGER,
    thumbnail TEXT, createdAt TEXT, storagePath TEXT
  );
  CREATE TABLE IF NOT EXISTS todos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, description TEXT,
    completed INTEGER DEFAULT 0, priority TEXT, dueDate TEXT, dueTime TEXT, createdAt TEXT
  );
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, date TEXT, type TEXT,
    notify INTEGER DEFAULT 0, createdAt TEXT
  );
  CREATE TABLE IF NOT EXISTS stickers (
    id TEXT PRIMARY KEY, imageData TEXT, x REAL DEFAULT 50, y REAL DEFAULT 50,
    width REAL DEFAULT 100, height REAL DEFAULT 100, zIndex INTEGER DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint TEXT PRIMARY KEY, data TEXT NOT NULL, createdAt TEXT
  );
  CREATE TABLE IF NOT EXISTS notifications_sent (key TEXT PRIMARY KEY, sentAt TEXT);
  CREATE TABLE IF NOT EXISTS todo_completions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, todoId INTEGER NOT NULL, title TEXT,
    occurrence TEXT, day TEXT, completedAt TEXT NOT NULL, xp INTEGER DEFAULT 0, onTime INTEGER DEFAULT 0,
    rolled INTEGER DEFAULT 0, prevDueDate TEXT, prevDueTime TEXT, prevDueSetAt TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_completions_day ON todo_completions(day);
  CREATE INDEX IF NOT EXISTS idx_completions_todo ON todo_completions(todoId);
  CREATE TABLE IF NOT EXISTS xp_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, todoId INTEGER, day TEXT, xp INTEGER, at TEXT,
    UNIQUE(kind, todoId)
  );
`);

function addColumn(table, column, type) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}
addColumn('todos', 'dueTime', 'TEXT');
addColumn('todos', 'category', "TEXT DEFAULT 'personal'");
addColumn('todos', 'completedAt', 'TEXT');
addColumn('events', 'notifyTime', 'TEXT');
addColumn('todos', 'recurrence', 'TEXT');           // JSON Recurrence (see server/recurrence.js)
addColumn('todos', 'recurAnchor', 'TEXT');          // first date of the series (occurrence math anchor)
addColumn('todos', 'dueSetAt', 'TEXT');             // when the due date was last set (planning bonus)
addColumn('events', 'recurrence', 'TEXT');
addColumn('files', 'hidden', 'INTEGER DEFAULT 0');
addColumn('files', 'format', 'INTEGER DEFAULT 1');   // 1 = legacy whole-file GCM, 2 = chunked
addColumn('files', 'thumbMime', 'TEXT');             // set once the thumbnail is an encrypted blob
addColumn('files', 'asset', 'INTEGER DEFAULT 0');     // theme-only file (sticker/background), not in the file list
addColumn('stickers', 'fileId', 'TEXT');
addColumn('stickers', 'mimeType', 'TEXT');
addColumn('stickers', 'rotation', 'REAL DEFAULT 0');
addColumn('stickers', 'opacity', 'REAL DEFAULT 1');

// Old reminder bookkeeping lived in settings as notified_* keys; it now has its own table.
db.prepare("DELETE FROM settings WHERE key LIKE 'notified\\_%' ESCAPE '\\'").run();

const plain = (row) => (row ? { ...row } : row);

// ---------- settings ----------
function getSetting(key, fallback = undefined) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return fallback; }
}
function setSetting(key, value) {
  db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, JSON.stringify(value));
}
function deleteSetting(key) {
  db.prepare('DELETE FROM settings WHERE key = ?').run(key);
}

// ---------- todos ----------
const TODO_FIELDS = ['title', 'description', 'completed', 'priority', 'category', 'dueDate', 'dueTime',
  'recurrence', 'recurAnchor', 'dueSetAt'];
const parseJson = (v) => { if (!v) return null; try { return JSON.parse(v); } catch { return null; } };
const toTodo = (r) => r && ({ ...r, completed: !!r.completed, recurrence: parseJson(r.recurrence) });
// recurrence is stored as JSON text
const dbValue = (k, v) => (k === 'completed' || k === 'notify' ? (v ? 1 : 0)
  : k === 'recurrence' ? (v ? JSON.stringify(v) : null) : v ?? null);

const todos = {
  list: () => db.prepare('SELECT * FROM todos ORDER BY id').all().map(toTodo),
  get: (id) => toTodo(plain(db.prepare('SELECT * FROM todos WHERE id = ?').get(id))),
  create(t, source) {
    const now = new Date().toISOString();
    const info = db.prepare(`INSERT INTO todos (title, description, completed, priority, category, dueDate, dueTime,
      recurrence, recurAnchor, dueSetAt, createdAt) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      t.title, t.description ?? null, t.priority ?? 'medium', t.category ?? 'personal',
      t.dueDate ?? null, t.dueTime ?? null, dbValue('recurrence', t.recurrence),
      t.recurAnchor ?? null, t.dueSetAt ?? (t.dueDate ? now : null), now);
    const item = todos.get(Number(info.lastInsertRowid));
    emit('todo', 'create', item.id, item, source);
    return item;
  },
  update(id, changes, source) {
    const current = todos.get(id);
    if (!current) return null;
    const keys = Object.keys(changes).filter(k => TODO_FIELDS.includes(k));
    const values = keys.map(k => dbValue(k, changes[k]));
    if ('completed' in changes && !!changes.completed !== current.completed) {
      keys.push('completedAt');
      values.push(changes.completed ? new Date().toISOString() : null);
    }
    if (keys.length) {
      db.prepare(`UPDATE todos SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE id = ?`).run(...values, id);
    }
    const item = todos.get(id);
    if (keys.length) emit('todo', 'update', id, item, source);
    return item;
  },
  remove(id, source) {
    const ok = db.prepare('DELETE FROM todos WHERE id = ?').run(id).changes > 0;
    if (ok) emit('todo', 'delete', id, null, source);
    return ok;
  },
};

// ---------- events ----------
const EVENT_FIELDS = ['title', 'date', 'type', 'notify', 'notifyTime', 'recurrence'];
const toEvent = (r) => r && ({ ...r, notify: !!r.notify, recurrence: parseJson(r.recurrence) });

const events = {
  list: () => db.prepare('SELECT * FROM events ORDER BY date, id').all().map(toEvent),
  get: (id) => toEvent(plain(db.prepare('SELECT * FROM events WHERE id = ?').get(id))),
  create(e, source) {
    const info = db.prepare(`INSERT INTO events (title, date, type, notify, notifyTime, recurrence, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
      e.title, e.date, e.type ?? 'note', e.notify ? 1 : 0, e.notifyTime ?? null,
      dbValue('recurrence', e.recurrence), new Date().toISOString());
    const item = events.get(Number(info.lastInsertRowid));
    emit('event', 'create', item.id, item, source);
    return item;
  },
  update(id, changes, source) {
    if (!events.get(id)) return null;
    const keys = Object.keys(changes).filter(k => EVENT_FIELDS.includes(k));
    if (keys.length) {
      const values = keys.map(k => dbValue(k, changes[k]));
      db.prepare(`UPDATE events SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE id = ?`).run(...values, id);
    }
    const item = events.get(id);
    if (keys.length) emit('event', 'update', id, item, source);
    return item;
  },
  remove(id, source) {
    const ok = db.prepare('DELETE FROM events WHERE id = ?').run(id).changes > 0;
    if (ok) emit('event', 'delete', id, null, source);
    return ok;
  },
};

// ---------- files ----------
const FILE_COLS = 'id, name, mimeType, size, createdAt, hidden, asset, format, thumbMime, storagePath';
const toMeta = (r) => r && ({
  id: r.id, name: r.name, mimeType: r.mimeType || 'application/octet-stream', size: r.size || 0,
  createdAt: r.createdAt, hidden: !!r.hidden, asset: !!r.asset, hasThumb: !!r.thumbMime, thumbMime: r.thumbMime || null,
});

const files = {
  list(includeHidden) {
    const sql = `SELECT ${FILE_COLS} FROM files WHERE asset = 0 ${includeHidden ? '' : 'AND hidden = 0'} ORDER BY createdAt DESC`;
    return db.prepare(sql).all().map(toMeta);
  },
  listAssets: () => db.prepare(`SELECT ${FILE_COLS} FROM files WHERE asset = 1 ORDER BY createdAt DESC`).all().map(toMeta),
  hiddenCount: () => db.prepare('SELECT COUNT(*) AS c FROM files WHERE hidden = 1 AND asset = 0').get().c,
  getRow: (id) => plain(db.prepare(`SELECT ${FILE_COLS} FROM files WHERE id = ?`).get(id)),
  get: (id) => toMeta(files.getRow(id)),
  create(f) {
    db.prepare(`INSERT INTO files (id, name, mimeType, size, createdAt, hidden, asset, format, thumbMime, storagePath, thumbnail)
      VALUES (?, ?, ?, ?, ?, 0, ?, 2, ?, NULL, NULL)`).run(f.id, f.name, f.mimeType, f.size, f.createdAt, f.asset ? 1 : 0, f.thumbMime ?? null);
    return files.get(f.id);
  },
  rename: (id, name) => db.prepare('UPDATE files SET name = ? WHERE id = ?').run(name, id),
  setAsset: (id, asset) => db.prepare('UPDATE files SET asset = ? WHERE id = ?').run(asset ? 1 : 0, id),
  setHidden: (id, hidden) => db.prepare('UPDATE files SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, id),
  remove: (id) => db.prepare('DELETE FROM files WHERE id = ?').run(id),
  // migration helpers
  legacyRows: () => db.prepare(`SELECT ${FILE_COLS} FROM files WHERE format IS NULL OR format = 1`).all().map(plain),
  legacyThumb: (id) => db.prepare('SELECT thumbnail FROM files WHERE id = ?').get(id)?.thumbnail || null,
  markMigrated: (id) => db.prepare('UPDATE files SET format = 2, storagePath = NULL WHERE id = ?').run(id),
  setThumb: (id, mime) => db.prepare('UPDATE files SET thumbMime = ?, thumbnail = NULL WHERE id = ?').run(mime, id),
  legacyThumbIds: () => db.prepare('SELECT id FROM files WHERE thumbnail IS NOT NULL AND thumbMime IS NULL').all().map(r => r.id),
};

// ---------- stickers ----------
const STICKER_FIELDS = ['x', 'y', 'width', 'height', 'rotation', 'opacity', 'zIndex'];
const stickers = {
  list: () => db.prepare('SELECT * FROM stickers ORDER BY zIndex ASC').all().map(plain),
  create(s) {
    db.prepare(`INSERT INTO stickers (id, fileId, mimeType, imageData, x, y, width, height, rotation, opacity, zIndex)
      VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`)
      .run(s.id, s.fileId, s.mimeType, s.x, s.y, s.width, s.height, s.rotation, s.opacity, s.zIndex);
    return { ...s, imageData: null };
  },
  update(id, changes) {
    const keys = Object.keys(changes).filter(k => STICKER_FIELDS.includes(k) && Number.isFinite(Number(changes[k])));
    if (!keys.length) return;
    db.prepare(`UPDATE stickers SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE id = ?`)
      .run(...keys.map(k => Number(changes[k])), id);
  },
  remove: (id) => db.prepare('DELETE FROM stickers WHERE id = ?').run(id),
  clear: () => db.prepare('DELETE FROM stickers').run(),
  removeByFile: (fileId) => db.prepare('DELETE FROM stickers WHERE fileId = ?').run(fileId),
  fileIds: () => db.prepare('SELECT DISTINCT fileId FROM stickers WHERE fileId IS NOT NULL').all().map(r => r.fileId),
  legacy: () => db.prepare('SELECT id, imageData FROM stickers WHERE fileId IS NULL AND imageData IS NOT NULL').all().map(plain),
  setFile: (id, fileId, mimeType) => db.prepare('UPDATE stickers SET fileId = ?, mimeType = ?, imageData = NULL WHERE id = ?').run(fileId, mimeType, id),
};

// ---------- push / reminders ----------
const push = {
  list: () => db.prepare('SELECT endpoint, data FROM push_subscriptions').all().map(r => JSON.parse(r.data)),
  add: (sub) => db.prepare(`INSERT INTO push_subscriptions (endpoint, data, createdAt) VALUES (?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET data = excluded.data`).run(sub.endpoint, JSON.stringify(sub), new Date().toISOString()),
  remove: (endpoint) => db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint),
};
const sent = {
  has: (key) => !!db.prepare('SELECT 1 FROM notifications_sent WHERE key = ?').get(key),
  mark: (key) => db.prepare('INSERT OR IGNORE INTO notifications_sent (key, sentAt) VALUES (?, ?)').run(key, new Date().toISOString()),
  prune: () => db.prepare('DELETE FROM notifications_sent WHERE sentAt < ?').run(new Date(Date.now() - 30 * 864e5).toISOString()),
};

// ---------- progression (see server/progress.js) ----------
// todo_completions: one row per completed task/occurrence (XP + history; kept when the task is deleted).
// xp_events: XP not tied to a completion (e.g. 'schedule'), at most once per (kind, todoId).
const completions = {
  add(c) {
    const info = db.prepare(`INSERT INTO todo_completions (todoId, title, occurrence, day, completedAt, xp, onTime,
      rolled, prevDueDate, prevDueTime, prevDueSetAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      c.todoId, c.title ?? null, c.occurrence ?? null, c.day, c.completedAt, c.xp | 0, c.onTime ? 1 : 0,
      c.rolled ? 1 : 0, c.prevDueDate ?? null, c.prevDueTime ?? null, c.prevDueSetAt ?? null);
    return Number(info.lastInsertRowid);
  },
  setRolled: (id, rolled) => db.prepare('UPDATE todo_completions SET rolled = ? WHERE id = ?').run(rolled ? 1 : 0, id),
  remove: (id) => db.prepare('DELETE FROM todo_completions WHERE id = ?').run(id),
  latestFor: (todoId) => plain(db.prepare('SELECT * FROM todo_completions WHERE todoId = ? ORDER BY id DESC LIMIT 1').get(todoId)),
  findOccurrence: (todoId, occurrence) => plain(db.prepare(
    'SELECT * FROM todo_completions WHERE todoId = ? AND occurrence IS ? ORDER BY id DESC LIMIT 1').get(todoId, occurrence)),
  totalXp: () => db.prepare('SELECT COALESCE(SUM(xp), 0) AS s FROM todo_completions').get().s,
  sinceDay: (day) => db.prepare('SELECT * FROM todo_completions WHERE day >= ? ORDER BY id').all(day).map(plain),
  onDay: (day) => db.prepare('SELECT * FROM todo_completions WHERE day = ? ORDER BY id').all(day).map(plain),
  recent: (limit) => db.prepare('SELECT * FROM todo_completions WHERE xp > 0 ORDER BY id DESC LIMIT ?').all(limit).map(plain),
};
const xpEvents = {
  add: (e) => db.prepare('INSERT OR IGNORE INTO xp_events (kind, todoId, day, xp, at) VALUES (?, ?, ?, ?, ?)')
    .run(e.kind, e.todoId ?? null, e.day, e.xp | 0, e.at).changes > 0,
  totalXp: () => db.prepare('SELECT COALESCE(SUM(xp), 0) AS s FROM xp_events').get().s,
  dayXp: (kind, day) => db.prepare('SELECT COALESCE(SUM(xp), 0) AS s FROM xp_events WHERE kind = ? AND day = ?').get(kind, day).s,
  sinceDay: (day) => db.prepare('SELECT * FROM xp_events WHERE day >= ?').all(day).map(plain),
};

module.exports = { db, getSetting, setSetting, deleteSetting, todos, events, files, stickers, push, sent, completions, xpEvents };

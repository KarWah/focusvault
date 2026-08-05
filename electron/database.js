const Database = require('better-sqlite3');
const path = require('path');
const { app } = require('electron');
const fs = require('fs-extra');

class VaultDatabase {
  constructor() {
    // Store DB in user data folder
    const dbPath = path.join(app.getPath('userData'), 'vault.sqlite');
    this.db = new Database(dbPath); // synchronous, fast
    this.init();
  }

  init() {
    // Enable WAL mode for better concurrency/performance
    this.db.pragma('journal_mode = WAL');

    // 1. Settings Table
    this.db.prepare(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT
      )
    `).run();

    // 2. Files Table (Metadata + Thumbnail)
    this.db.prepare(`
      CREATE TABLE IF NOT EXISTS files (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        mimeType TEXT,
        size INTEGER,
        thumbnail TEXT,
        createdAt TEXT,
        storagePath TEXT
      )
    `).run();

    // 3. Todos Table
    this.db.prepare(`
      CREATE TABLE IF NOT EXISTS todos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT,
        description TEXT,
        completed INTEGER DEFAULT 0,
        priority TEXT,
        dueDate TEXT,
        dueTime TEXT,
        createdAt TEXT
      )
    `).run();

    // Migration: Add dueTime column if it doesn't exist
    try {
      this.db.prepare('ALTER TABLE todos ADD COLUMN dueTime TEXT').run();
    } catch (e) {
      // Column already exists, ignore
    }

    // Migration: Add hidden column to files table
    try {
      this.db.prepare('ALTER TABLE files ADD COLUMN hidden INTEGER DEFAULT 0').run();
    } catch (e) {
      // Column already exists, ignore
    }

    // 4. Calendar Table
    this.db.prepare(`
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT,
        date TEXT,
        type TEXT,
        notify INTEGER DEFAULT 0,
        createdAt TEXT
      )
    `).run();

    // 5. Theme Stickers Table (for draggable stickers)
    this.db.prepare(`
      CREATE TABLE IF NOT EXISTS stickers (
        id TEXT PRIMARY KEY,
        imageData TEXT,
        x REAL DEFAULT 50,
        y REAL DEFAULT 50,
        width REAL DEFAULT 100,
        height REAL DEFAULT 100,
        zIndex INTEGER DEFAULT 1
      )
    `).run();

    console.log('SQLite Database initialized');
  }

  // --- SETTINGS ---
  getSettings() {
    const rows = this.db.prepare('SELECT key, value FROM settings').all();
    const settings = {};
    rows.forEach(r => settings[r.key] = JSON.parse(r.value));
    return settings;
  }

  saveSetting(key, value) {
    this.db.prepare(`
      INSERT INTO settings (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(key, JSON.stringify(value));
  }

  // --- FILES ---
  createFile(file) {
    const stmt = this.db.prepare(`
      INSERT INTO files (id, name, mimeType, size, thumbnail, createdAt, storagePath)
      VALUES (@id, @name, @mimeType, @size, @thumbnail, @createdAt, @storagePath)
    `);
    stmt.run(file);
    return file.id;
  }

  getAllFiles() {
    // This is INSTANT because we aren't loading the 1GB video file, just text/thumb
    return this.db.prepare('SELECT * FROM files ORDER BY createdAt DESC').all();
  }

  getFile(id) {
    return this.db.prepare('SELECT * FROM files WHERE id = ?').get(id);
  }

  deleteFile(id) {
    this.db.prepare('DELETE FROM files WHERE id = ?').run(id);
  }

  // Get files with optional hidden filter
  getFilesFiltered(showHidden = false) {
    if (showHidden) {
      return this.db.prepare('SELECT * FROM files ORDER BY createdAt DESC').all();
    }
    return this.db.prepare('SELECT * FROM files WHERE hidden = 0 ORDER BY createdAt DESC').all();
  }

  // Get only hidden files
  getHiddenFiles() {
    return this.db.prepare('SELECT * FROM files WHERE hidden = 1 ORDER BY createdAt DESC').all();
  }

  // Get count of hidden files
  getHiddenFileCount() {
    const result = this.db.prepare('SELECT COUNT(*) as count FROM files WHERE hidden = 1').get();
    return result.count;
  }

  // Update file hidden status
  updateFileHidden(id, hidden) {
    this.db.prepare('UPDATE files SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, id);
  }

  // --- TODOS ---
  getAllTodos() {
    const todos = this.db.prepare('SELECT * FROM todos').all();
    return todos.map(t => ({ ...t, completed: !!t.completed }));
  }

  createTodo(todo) {
    const info = this.db.prepare(`
      INSERT INTO todos (title, description, completed, priority, dueDate, dueTime, createdAt)
      VALUES (@title, @description, @completed, @priority, @dueDate, @dueTime, @createdAt)
    `).run({
      ...todo,
      completed: todo.completed ? 1 : 0,
      dueTime: todo.dueTime || null,
      createdAt: new Date().toISOString()
    });
    return info.lastInsertRowid;
  }

  updateTodo(id, updates) {
    // Construct dynamic update query
    const keys = Object.keys(updates);
    if (keys.length === 0) return;
    
    const sets = keys.map(k => `${k} = @${k}`).join(', ');
    const stmt = this.db.prepare(`UPDATE todos SET ${sets} WHERE id = @id`);
    
    const data = { ...updates, id };
    if (data.completed !== undefined) data.completed = data.completed ? 1 : 0;
    
    stmt.run(data);
  }

  deleteTodo(id) {
    this.db.prepare('DELETE FROM todos WHERE id = ?').run(id);
  }

  getTodosByDate(date) {
    const todos = this.db.prepare('SELECT * FROM todos WHERE dueDate = ?').all(date);
    return todos.map(t => ({ ...t, completed: !!t.completed }));
  }

  // --- EVENTS ---
  getEvents() {
    const events = this.db.prepare('SELECT * FROM events').all();
    return events.map(e => ({ ...e, notify: !!e.notify }));
  }

  createEvent(event) {
    this.db.prepare(`
      INSERT INTO events (title, date, type, notify, createdAt)
      VALUES (@title, @date, @type, @notify, @createdAt)
    `).run({
      ...event,
      notify: event.notify ? 1 : 0,
      createdAt: new Date().toISOString()
    });
  }

  deleteEvent(id) {
    this.db.prepare('DELETE FROM events WHERE id = ?').run(id);
  }

  // --- STICKERS ---
  getAllStickers() {
    return this.db.prepare('SELECT * FROM stickers ORDER BY zIndex ASC').all();
  }

  createSticker(sticker) {
    this.db.prepare(`
      INSERT INTO stickers (id, imageData, x, y, width, height, zIndex)
      VALUES (@id, @imageData, @x, @y, @width, @height, @zIndex)
    `).run(sticker);
    return sticker.id;
  }

  updateSticker(id, updates) {
    const keys = Object.keys(updates);
    if (keys.length === 0) return;

    const sets = keys.map(k => `${k} = @${k}`).join(', ');
    this.db.prepare(`UPDATE stickers SET ${sets} WHERE id = @id`).run({ ...updates, id });
  }

  deleteSticker(id) {
    this.db.prepare('DELETE FROM stickers WHERE id = ?').run(id);
  }

  clearAllStickers() {
    this.db.prepare('DELETE FROM stickers').run();
  }
}

module.exports = VaultDatabase;
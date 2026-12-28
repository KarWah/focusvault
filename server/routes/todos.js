// Route module: registered by server/app.js.
const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const config = require('../config');
const db = require('../db');
const auth = require('../auth');
const store = require('../blobstore');
const vault = require('../vault');
const notify = require('../notify');
const { inlineContentType, mimeFromName, makeThumbnail } = require('../media');
const {
  HttpError, wrap, intId, DATE_RE, TIME_RE, PRIORITIES, CATEGORIES, EVENT_TYPES,
  str, pattern, oneOf, compact, isLocal, requireSession, requireLocal,
} = require('../http');

module.exports = function register(app) {
// ---------- todos ----------
function todoInput(b, creating) {
  return compact({
    title: str(b.title, 'title', { max: 500, required: creating, allowNull: false }),
    description: str(b.description, 'description', { max: 5000 }),
    completed: b.completed === undefined ? undefined : !!b.completed,
    priority: oneOf(b.priority, 'priority', PRIORITIES),
    category: oneOf(b.category, 'category', CATEGORIES),
    dueDate: pattern(b.dueDate, 'dueDate', DATE_RE),
    dueTime: pattern(b.dueTime, 'dueTime', TIME_RE),
  });
}
app.get('/api/todos', (req, res) => res.json(db.todos.list()));
app.post('/api/todos', (req, res) => res.status(201).json(db.todos.create(todoInput(req.body || {}, true))));
app.patch('/api/todos/:id', (req, res) => {
  const t = db.todos.update(intId(req.params.id), todoInput(req.body || {}, false));
  if (!t) throw new HttpError(404, 'Task not found');
  res.json(t);
});
app.delete('/api/todos/:id', (req, res) => {
  if (!db.todos.remove(intId(req.params.id))) throw new HttpError(404, 'Task not found');
  res.json({ ok: true });
});

// ---------- events ----------
function eventInput(b, creating) {
  return compact({
    title: str(b.title, 'title', { max: 500, required: creating, allowNull: false }),
    date: creating || b.date !== undefined ? pattern(b.date ?? '', 'date', DATE_RE) ?? (() => { throw new HttpError(400, 'date is required'); })() : undefined,
    type: oneOf(b.type, 'type', EVENT_TYPES),
    notify: b.notify === undefined ? undefined : !!b.notify,
    notifyTime: pattern(b.notifyTime, 'notifyTime', TIME_RE),
  });
}
app.get('/api/events', (req, res) => res.json(db.events.list()));
app.post('/api/events', (req, res) => res.status(201).json(db.events.create(eventInput(req.body || {}, true))));
app.patch('/api/events/:id', (req, res) => {
  const e = db.events.update(intId(req.params.id), eventInput(req.body || {}, false));
  if (!e) throw new HttpError(404, 'Note not found');
  res.json(e);
});
app.delete('/api/events/:id', (req, res) => {
  if (!db.events.remove(intId(req.params.id))) throw new HttpError(404, 'Note not found');
  res.json({ ok: true });
});
};

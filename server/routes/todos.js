// Route module: registered by server/app.js. Todos, calendar notes/events and progression.
const db = require('../db');
const progress = require('../progress');
const R = require('../recurrence');
const {
  HttpError, intId, DATE_RE, TIME_RE, PRIORITIES, CATEGORIES, EVENT_TYPES,
  str, pattern, oneOf, compact,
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
    recurrence: R.normalize(b.recurrence),
  });
}

// Keep the recurrence anchor / planning timestamp in step with user edits.
// A recurring task always has a due date (the first occurrence on/after today if none was given).
function prepareSchedule(input, current) {
  const rec = 'recurrence' in input ? input.recurrence : current?.recurrence || null;
  let due = 'dueDate' in input ? input.dueDate : current?.dueDate || null;
  if (rec && !due) {
    const today = progress.localNow().date;
    due = R.firstOnOrAfter(rec, today, today) || today;
    input.dueDate = due;
  }
  if ('dueDate' in input && current && input.dueDate !== current.dueDate) input.dueSetAt = due ? new Date().toISOString() : null;
  if ('recurrence' in input || ('dueDate' in input && (!current || input.dueDate !== current.dueDate))) {
    input.recurAnchor = rec ? due : null;
  }
  if (!due && 'dueDate' in input) input.dueTime = null;
  return input;
}

const found = (t, what = 'Task') => { if (!t) throw new HttpError(404, `${what} not found`); return t; };
// Flatten { todo, ...extras } into "Todo plus extra fields" responses.
const withExtras = ({ todo, completionId: _completionId, ...extra }) => ({ ...todo, ...extra });

app.get('/api/todos', (req, res) => res.json(db.todos.list()));
app.post('/api/todos', (req, res) => {
  const t = db.todos.create(prepareSchedule(todoInput(req.body || {}, true), null));
  const scheduleXp = progress.awardSchedule(null, t);
  res.status(201).json(scheduleXp ? { ...t, xpGained: scheduleXp } : t);
});
app.patch('/api/todos/:id', (req, res) => {
  const id = intId(req.params.id);
  const current = found(db.todos.get(id));
  const input = todoInput(req.body || {}, false);
  const wantDone = input.completed;
  delete input.completed;
  prepareSchedule(input, current);
  let todo = Object.keys(input).length ? db.todos.update(id, input) : current;
  const scheduleXp = progress.awardSchedule(current, todo);
  let extra = {};
  if (wantDone === true && !todo.completed) {
    const r = progress.completeTodo(id);
    todo = r.todo;
    extra = withExtras(r);
  } else if (wantDone === false && todo.completed) {
    const r = progress.undoComplete(id);
    todo = r.todo;
    extra = withExtras(r);
  }
  if (scheduleXp) extra.xpGained = (extra.xpGained || 0) + scheduleXp;
  res.json({ ...todo, ...extra });
});
app.delete('/api/todos/:id', (req, res) => {
  if (!db.todos.remove(intId(req.params.id))) throw new HttpError(404, 'Task not found');
  res.json({ ok: true });
});

// Used by notification action buttons (service worker) and the UI.
app.post('/api/todos/:id/complete', (req, res) => {
  res.json(withExtras(found(progress.completeTodo(intId(req.params.id)))));
});
app.post('/api/todos/:id/undo-complete', (req, res) => {
  res.json(withExtras(found(progress.undoComplete(intId(req.params.id)))));
});
app.post('/api/todos/:id/snooze', (req, res) => {
  const id = intId(req.params.id);
  const t = found(db.todos.get(id));
  if (t.completed) throw new HttpError(409, 'Task is already done');
  const minutes = req.body?.minutes === undefined ? 60 : Number(req.body.minutes);
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 7 * 1440) throw new HttpError(400, 'minutes must be 5–10080');
  const p = R.zoneParts(new Date(Date.now() + minutes * 60000), progress.timeZone());
  // Keep the recurrence anchor: snoozing moves this occurrence only.
  res.json(db.todos.update(id, { dueDate: p.date, dueTime: p.time }));
});
// Move unfinished tasks. to: 'tomorrow' (default; moves overdue + due today) | 'today' (moves overdue).
app.post('/api/todos/reschedule-overdue', (req, res) => {
  const to = req.body?.to ?? 'tomorrow';
  if (to !== 'tomorrow' && to !== 'today') throw new HttpError(400, "to must be 'tomorrow' or 'today'");
  const today = progress.localNow().date;
  const target = to === 'tomorrow' ? R.addDays(today, 1) : today;
  const now = new Date().toISOString();
  const moved = [];
  for (const t of db.todos.list()) {
    if (t.completed || !t.dueDate || t.dueDate >= target) continue;
    moved.push(db.todos.update(t.id, { dueDate: target, dueSetAt: now }));
  }
  res.json({ count: moved.length, todos: moved });
});

// ---------- progression ----------
app.get('/api/progress', (req, res) => res.json(progress.summary()));
app.put('/api/progress/settings', (req, res) => {
  progress.saveSettings(req.body || {});
  res.json(progress.summary());
});
app.put('/api/progress/top3', (req, res) => res.json(progress.setTop3(req.body?.ids)));

// ---------- events ----------
function eventInput(b, creating) {
  return compact({
    title: str(b.title, 'title', { max: 500, required: creating, allowNull: false }),
    date: creating || b.date !== undefined ? pattern(b.date ?? '', 'date', DATE_RE) ?? (() => { throw new HttpError(400, 'date is required'); })() : undefined,
    type: oneOf(b.type, 'type', EVENT_TYPES),
    notify: b.notify === undefined ? undefined : !!b.notify,
    notifyTime: pattern(b.notifyTime, 'notifyTime', TIME_RE),
    recurrence: R.normalize(b.recurrence),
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

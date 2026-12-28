// Gentle progression: XP for planning and finishing, levels, a forgiving weekly goal, "today's top 3".
// XP is never taken away for missing things; only an immediate undo reverses a completion.
// Also owns completing a task (recording the completion and rolling recurring tasks forward).
const { getSetting, setSetting, todos, completions, xpEvents } = require('./db');
const R = require('./recurrence');

const UNDO_MS = 10 * 60 * 1000;          // a completion can be undone for 10 minutes
const DAILY_COMPLETION_CAP = 250;         // completion XP per local day
const SCHEDULE_XP = 2;                    // giving a task a date + time
const SCHEDULE_DAILY_CAP = 10;
const BASE_XP = { low: 5, medium: 10, high: 15, urgent: 20 };
const PLAN_BONUS = 5;                     // due date set >= 1 h before completion
const ON_TIME_BONUS = 5;                  // completed on/before its due time
const TOP3_BONUS = 10;                    // each of today's top 3
const TOP3_ALL_BONUS = 25;                // all three done
const PLAN_LEAD_MS = 60 * 60 * 1000;

const TITLES = [
  'Getting started', 'Warming up', 'First steps', 'On a roll', 'Momentum',
  'Steady hands', 'Finding rhythm', 'Clear head', 'Making waves', 'In the zone',
  'Locked in', 'Flow state', 'Well oiled', 'Trailblazer', 'Clockwork',
  'Powerhouse', 'Unstoppable', 'Master planner', 'Zen master', 'Legend',
];
const MAX_TITLED = TITLES.length;

// ---------- settings / time ----------
const DEFAULTS = { enabled: true, weeklyGoal: 15, celebrate: true };

function timeZone() {
  const tz = getSetting('timezone', null);
  return R.validTimeZone(tz) ? tz : R.defaultTimeZone();
}
function setTimeZone(tz) {
  if (!R.validTimeZone(tz)) { const e = new Error('Invalid timezone'); e.status = 400; throw e; }
  setSetting('timezone', tz);
}
const localNow = (now = new Date()) => R.zoneParts(now, timeZone());

function settings() {
  const s = { ...DEFAULTS, ...(getSetting('progress', null) || {}) };
  return { enabled: !!s.enabled, weeklyGoal: s.weeklyGoal, celebrate: !!s.celebrate, timezone: timeZone() };
}
function saveSettings(b) {
  const cur = { ...DEFAULTS, ...(getSetting('progress', null) || {}) };
  if ('enabled' in b) cur.enabled = !!b.enabled;
  if ('celebrate' in b) cur.celebrate = !!b.celebrate;
  if ('weeklyGoal' in b) {
    const n = Number(b.weeklyGoal);
    if (!Number.isInteger(n) || n < 1 || n > 500) { const e = new Error('weeklyGoal must be 1–500'); e.status = 400; throw e; }
    cur.weeklyGoal = n;
  }
  if (b.timezone !== undefined) setTimeZone(b.timezone);
  setSetting('progress', { enabled: cur.enabled, weeklyGoal: cur.weeklyGoal, celebrate: cur.celebrate });
  return settings();
}

// ---------- levels ----------
// Cumulative XP needed to reach level n: 100·(n−1)^1.5  (L2 100, L3 283, L5 800, L10 2700, L20 8282).
const threshold = (n) => Math.round(100 * Math.pow(Math.max(0, n - 1), 1.5));
const titleFor = (n) => TITLES[Math.min(n, MAX_TITLED) - 1];
function levelFor(total) {
  let n = Math.max(1, Math.floor(Math.pow(total / 100, 2 / 3)) + 1);
  while (n > 1 && threshold(n) > total) n--;
  while (threshold(n + 1) <= total) n++;
  return {
    level: n, levelTitle: titleFor(n),
    xpIntoLevel: total - threshold(n), xpForNextLevel: threshold(n + 1) - threshold(n),
  };
}
const totalXp = () => completions.totalXp() + xpEvents.totalXp();
const levels = () => TITLES.map((title, i) => ({ level: i + 1, title, xp: threshold(i + 1) }));

// ---------- top 3 ----------
function top3Ids(today) {
  const t = getSetting('top3', null);
  return t && t.date === today && Array.isArray(t.ids) ? t.ids : [];
}
function setTop3(ids) {
  if (!Array.isArray(ids) || ids.length > 3) { const e = new Error('Pick up to 3 tasks'); e.status = 400; throw e; }
  const clean = [...new Set(ids.map(Number))];
  for (const id of clean) {
    if (!Number.isInteger(id) || !todos.get(id)) { const e = new Error('Unknown task'); e.status = 400; throw e; }
  }
  setSetting('top3', { date: localNow().date, ids: clean });
  return summary().today;
}

// ---------- XP for one completion ----------
function completionXp(t, now, tz, today) {
  const parts = [];
  parts.push({ label: 'Done', xp: BASE_XP[t.priority] || BASE_XP.medium });
  const setAt = t.dueSetAt || (t.dueDate ? t.createdAt : null);
  if (t.dueDate && setAt && now - Date.parse(setAt) >= PLAN_LEAD_MS) parts.push({ label: 'Planned ahead', xp: PLAN_BONUS });
  const onTime = !!t.dueDate && now <= R.zonedInstant(t.dueDate, t.dueTime || '23:59', tz);
  if (onTime) parts.push({ label: 'On time', xp: ON_TIME_BONUS });

  const ids = top3Ids(today);
  if (ids.includes(t.id)) {
    parts.push({ label: 'Top 3', xp: TOP3_BONUS });
    const doneBefore = new Set(completions.onDay(today).map((c) => c.todoId));
    const allBefore = ids.length >= 3 && ids.every((id) => doneBefore.has(id));
    doneBefore.add(t.id);
    if (!allBefore && ids.length >= 3 && ids.every((id) => doneBefore.has(id))) parts.push({ label: 'All top 3', xp: TOP3_ALL_BONUS });
  }
  let xp = parts.reduce((s, p) => s + p.xp, 0);
  const earned = completions.onDay(today).reduce((s, c) => s + (c.xp || 0), 0);
  const room = Math.max(0, DAILY_COMPLETION_CAP - earned);
  if (xp > room) { parts.push({ label: 'Daily cap', xp: room - xp }); xp = room; }
  return { xp, onTime, parts };
}

/**
 * Complete a task. Recurring tasks roll forward to their next occurrence (completed stays false)
 * unless the series has ended. Returns { todo, xpGained, xpBreakdown, levelUp, rolledOver, completedOccurrence }.
 */
function completeTodo(id, source) {
  const t = todos.get(id);
  if (!t) return null;
  if (t.completed) return { todo: t, xpGained: 0, xpBreakdown: [], levelUp: null, rolledOver: false, completedOccurrence: null };
  const now = new Date();
  const tz = timeZone();
  const today = R.zoneParts(now, tz).date;
  const occurrence = t.dueDate || today;
  const before = levelFor(totalXp());

  let next = null;
  let anchor = null;
  if (t.recurrence) {
    anchor = t.recurAnchor || t.dueDate || today;
    // Next occurrence after the completed one, but not in the past: missed occurrences are skipped.
    const from = t.dueDate && t.dueDate >= today ? t.dueDate : R.addDays(today, -1);
    next = R.nextAfter(t.recurrence, anchor, from);
  }

  // A one-off task earns XP once (re-checking it later gives nothing).
  const already = !t.recurrence && completions.findOccurrence(t.id, occurrence);
  let xp = 0;
  let parts = [];
  let completionId = null;
  if (!already) {
    const r = completionXp(t, now, tz, today);
    // A recurring task earns XP at most once per day (no farming by completing ahead repeatedly).
    const again = t.recurrence && completions.onDay(today).some((c) => c.todoId === t.id && c.xp > 0);
    xp = again ? 0 : r.xp;
    parts = again ? [] : r.parts;
    completionId = completions.add({
      todoId: t.id, title: t.title, occurrence, day: today, completedAt: now.toISOString(), xp, onTime: !again && r.onTime,
      rolled: !!next, prevDueDate: t.dueDate, prevDueTime: t.dueTime, prevDueSetAt: t.dueSetAt,
    });
  }

  const todo = next
    ? todos.update(id, { dueDate: next, recurAnchor: anchor, dueSetAt: now.toISOString() }, source)
    : todos.update(id, { completed: true }, source);
  const after = levelFor(totalXp());
  return {
    todo,
    xpGained: xp,
    xpBreakdown: parts,
    levelUp: after.level > before.level ? { level: after.level, title: after.levelTitle } : null,
    rolledOver: !!next,
    completedOccurrence: occurrence,
    completionId,
  };
}

/**
 * Undo the latest completion if it happened in the last 10 minutes: removes its XP and, for a rolled
 * recurring task, moves the due date back. Otherwise just marks a completed task as not done (XP stays).
 * Returns { todo, undone, xpRemoved } or null if the task doesn't exist.
 */
function undoComplete(id, source) {
  const t = todos.get(id);
  if (!t) return null;
  const c = completions.latestFor(id);
  const recent = c && Date.now() - Date.parse(c.completedAt) <= UNDO_MS && (c.rolled || t.completed);
  if (!recent) {
    const todo = t.completed ? todos.update(id, { completed: false }, source) : t;
    return { todo, undone: false, xpRemoved: 0 };
  }
  completions.remove(c.id);
  const todo = c.rolled
    ? todos.update(id, { dueDate: c.prevDueDate, dueTime: c.prevDueTime, dueSetAt: c.prevDueSetAt, completed: false }, source)
    : todos.update(id, { completed: false }, source);
  return { todo, undone: true, xpRemoved: c.xp || 0 };
}

/** Small XP for giving a task a date + time (once per task, capped per day). Returns XP awarded. */
function awardSchedule(before, after) {
  if (!after || after.completed || !after.dueDate || !after.dueTime) return 0;
  if (before && before.dueDate && before.dueTime) return 0;
  const today = localNow().date;
  if (xpEvents.dayXp('schedule', today) + SCHEDULE_XP > SCHEDULE_DAILY_CAP) return 0;
  return xpEvents.add({ kind: 'schedule', todoId: after.id, day: today, xp: SCHEDULE_XP, at: new Date().toISOString() }) ? SCHEDULE_XP : 0;
}

// ---------- summary ----------
function summary() {
  const today = localNow().date;
  const total = totalXp();
  const weekStart = R.addDays(today, -((R.dow(today) + 6) % 7)); // Monday
  const since = R.addDays(today, -27);
  const from = weekStart < since ? weekStart : since;
  const rows = completions.sinceDay(from);
  const extra = xpEvents.sinceDay(from);

  const days = new Map();
  for (let i = 27; i >= 0; i--) days.set(R.addDays(today, -i), { date: R.addDays(today, -i), done: 0, xp: 0 });
  for (const c of rows) { const d = days.get(c.day); if (d) { d.done += 1; d.xp += c.xp || 0; } }
  for (const e of extra) { const d = days.get(e.day); if (d) d.xp += e.xp || 0; }

  const week = rows.filter((c) => c.day >= weekStart);
  const s = settings();
  const ids = top3Ids(today).filter((id) => todos.get(id));
  const doneToday = rows.filter((c) => c.day === today);
  const doneIds = new Set(doneToday.map((c) => c.todoId));
  return {
    xp: total,
    ...levelFor(total),
    weekly: { goal: s.weeklyGoal, done: week.length, daysActive: new Set(week.map((c) => c.day)).size, weekStart },
    today: { date: today, done: doneToday.length, top3: ids, top3Done: ids.filter((id) => doneIds.has(id)).length, top3DoneIds: ids.filter((id) => doneIds.has(id)) },
    history: [...days.values()],
    recent: completions.recent(8).map((c) => ({ title: c.title, xp: c.xp, at: c.completedAt })),
    levels: levels(),
    settings: s,
  };
}

module.exports = {
  settings, saveSettings, timeZone, setTimeZone, localNow, summary, setTop3, top3Ids,
  completeTodo, undoComplete, awardSchedule, levelFor, threshold, UNDO_MS,
};

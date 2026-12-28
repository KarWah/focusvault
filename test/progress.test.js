// Run: node test/progress.test.js  (uses a scratch data dir, never the real vault)
const assert = require('assert'); const fs = require('fs');
const dir = process.argv[2] || require('path').join(require('os').homedir(), '.cache/focusvault-dev/progress-test'); fs.rmSync(dir, { recursive: true, force: true }); process.env.FOCUSVAULT_DATA_DIR = dir;
const db = require('../server/db.js');
const P = require('../server/progress.js');
let n = 0; const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m ?? `${JSON.stringify(a)} != ${JSON.stringify(b)}`); n++; };
eq(P.levelFor(0).level, 1); eq(P.levelFor(99).level, 1); eq(P.levelFor(100).level, 2); eq(P.levelFor(283).level, 3);
eq(P.levelFor(8282).level, 20); eq(P.levelFor(8282).levelTitle, 'Legend'); eq(P.levelFor(150).xpIntoLevel, 50); eq(P.levelFor(150).xpForNextLevel, 183);
const today = P.localNow().date;
const twoHAgo = new Date(Date.now() - 2 * 3600e3).toISOString();
const mk = (o) => db.todos.create({ title: 't', dueDate: today, dueSetAt: twoHAgo, ...o });
const a = mk({ priority: 'low' }), b = mk({ priority: 'medium' }), c = mk({ priority: 'urgent' });
P.setTop3([a.id, b.id, c.id]);
let r = P.completeTodo(a.id); eq(r.xpGained, 5 + 5 + 5 + 10, 'low+plan+ontime+top3');
r = P.completeTodo(b.id); eq(r.xpGained, 10 + 5 + 5 + 10);
r = P.completeTodo(c.id); eq(r.xpGained, 20 + 5 + 5 + 10 + 25, 'all top3'); eq(r.levelUp, { level: 2, title: 'Warming up' }, 'level up at 100+');
eq(P.summary().today.top3Done, 3);
r = P.undoComplete(c.id); eq(r.xpRemoved, 65); eq(P.summary().xp, 55);
r = P.completeTodo(c.id); eq(r.xpGained, 65, 'redo gets all-3 bonus again');
eq(P.completeTodo(c.id).xpGained, 0, 'already done');
// one-off re-check after undo window: no XP again
db.db.prepare('UPDATE todo_completions SET completedAt = ? WHERE todoId = ?').run(new Date(Date.now() - 3600e3).toISOString(), a.id);
r = P.undoComplete(a.id); eq([r.undone, r.xpRemoved, r.todo.completed], [false, 0, false], 'late uncheck keeps XP');
eq(P.completeTodo(a.id).xpGained, 0, 'no double XP');
// recurring: once per day
const d = mk({ recurrence: { freq: 'daily', interval: 1 }, recurAnchor: today });
eq(P.completeTodo(d.id).xpGained > 0, true); eq(P.completeTodo(d.id).xpGained, 0, 'recurring once/day');
// daily cap 250
let total = 0; for (let i = 0; i < 20; i++) total += P.completeTodo(mk({ priority: 'urgent' }).id).xpGained;
const dayXp = P.summary().history.at(-1).xp; eq(dayXp, 250, 'cap: ' + dayXp);
// schedule xp: once per task, max 10/day
let s = 0; for (let i = 0; i < 8; i++) { const t = db.todos.create({ title: 's', dueDate: today, dueTime: '10:00' }); s += P.awardSchedule(null, t); s += P.awardSchedule(null, t); }
eq(s, 10, 'schedule cap');
// settings
eq(P.saveSettings({ enabled: false, weeklyGoal: 5 }).enabled, false); assert.throws(() => P.saveSettings({ weeklyGoal: 0 })); n++;
console.log(`progress: ${n} assertions passed`);

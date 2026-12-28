// Run: node test/notify.test.js  (uses a scratch data dir, never the real vault)
const assert = require('assert');
const fs = require('fs');
const dir = process.argv[2] || require('path').join(require('os').homedir(), '.cache/focusvault-dev/notify-test'); fs.rmSync(dir, { recursive: true, force: true });
process.env.FOCUSVAULT_DATA_DIR = dir;
const db = require('../server/db.js');
const notify = require('../server/notify.js');
const progress = require('../server/progress.js');
const tz = 'America/New_York';
const at = (s) => new Date(s); // ISO with offset
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const run = async (iso) => { const sent = []; await notify.tick(at(iso), async (p) => sent.push(p)); return sent; };

(async () => {
  notify.saveSettings({ enabled: true, timezone: tz, reminderMinutes: 30 });
  const s = notify.settings();
  ok(s.morningEnabled && s.atDue && !s.eveningEnabled && s.quietEnabled && s.morningTime === '08:30' && s.quietStart === '22:00', 'defaults');
  assert.throws(() => notify.saveSettings({ morningTime: '25:00' }), /Invalid morningTime/); n++;
  ok(notify.inQuiet(s, '23:00') && notify.inQuiet(s, '03:00') && notify.inQuiet(s, '07:29') && !notify.inQuiet(s, '07:30') && !notify.inQuiet(s, '21:59'), 'quiet wrap');

  // Day: 2027-03-10 (Wed) in New York (UTC-5 before DST on 03-14)
  db.todos.create({ title: 'Overdue thing', dueDate: '2027-03-08' });
  db.todos.create({ title: 'Today A', dueDate: '2027-03-10' });
  const late = db.todos.create({ title: 'Late night', dueDate: '2027-03-10', dueTime: '23:00' });
  const call = db.todos.create({ title: 'Call bank', dueDate: '2027-03-10', dueTime: '10:00', description: 'ask about fees' });
  db.events.create({ title: 'Mom birthday', date: '1960-03-10', type: 'birthday', notify: true, notifyTime: '09:00', recurrence: { freq: 'yearly', interval: 1 } });

  let r = await run('2027-03-10T08:00:00-05:00');
  ok(r.length === 0, 'nothing before 08:30: ' + JSON.stringify(r));
  r = await run('2027-03-10T08:31:00-05:00');
  ok(r.length === 1 && r[0].tag === 'morning' && r[0].title === '3 tasks today (1 overdue)' && r[0].url === '/?view=today&top3=1', 'morning ' + JSON.stringify(r));
  ok(/1 note/.test(r[0].body), 'morning mentions note');
  r = await run('2027-03-10T08:40:00-05:00');
  ok(r.length === 0, 'morning dedup');
  r = await run('2027-03-10T09:31:00-05:00');
  ok(r.length === 2 && r.some(p => p.title === 'Due in 29 min: Call bank') && r.some(p => p.title === 'Birthday: Mom birthday'), 'before-reminder + recurring event ' + JSON.stringify(r));
  r = await run('2027-03-10T10:00:30-05:00');
  ok(r.length === 1 && r[0].todoId === call.id && r[0].actions.map(a => a.action).join() === 'done,snooze' && r[0].body.startsWith('Due now'), 'at due ' + JSON.stringify(r));
  r = await run('2027-03-10T10:01:30-05:00');
  ok(r.length === 0, 'due dedup');

  // quiet hours: 23:00 due is deferred to 07:30 next day
  r = await run('2027-03-10T22:30:00-05:00'); ok(r.length === 0, 'quiet: no before-reminder');
  r = await run('2027-03-10T23:01:00-05:00'); ok(r.length === 0, 'quiet: deferred');
  r = await run('2027-03-11T07:00:00-05:00'); ok(r.length === 0, 'still quiet');
  r = await run('2027-03-11T07:31:00-05:00');
  ok(r.some(p => p.todoId === late.id && /Was due at 23:00/.test(p.body)), 'deferred due sent after quiet ' + JSON.stringify(r));

  // morning time inside quiet hours -> sent at quiet end
  notify.saveSettings({ morningTime: '06:00' });
  r = await run('2027-03-12T06:05:00-05:00'); ok(!r.some(p => p.tag === 'morning'), 'morning held in quiet');
  r = await run('2027-03-12T07:31:00-05:00'); ok(r.some(p => p.tag === 'morning'), 'morning at quiet end');
  r = await run('2027-03-13T12:00:00-05:00'); ok(!r.some(p => p.tag === 'morning'), 'no stale morning after 3h window');
  notify.saveSettings({ morningTime: '08:30' });

  // evening review
  notify.saveSettings({ eveningEnabled: true });
  db.todos.update(late.id, { dueDate: '2027-03-14', dueTime: null });
  r = await run('2027-03-13T20:35:00-05:00');
  ok(r.length === 1 && r[0].tag === 'evening' && /left\. Move them to tomorrow\?/.test(r[0].body) && r[0].url === '/?view=today&review=1', 'evening ' + JSON.stringify(r));

  // batch: 3 tasks due at the same time -> one summary
  for (const t of ['x', 'y', 'z']) db.todos.create({ title: t, dueDate: '2027-03-15', dueTime: '12:00' });
  r = await run('2027-03-15T12:00:30-04:00'); // after DST
  ok(r.filter(p => p.tag === 'due-batch').length === 1 && !r.some(p => p.actions), 'batch ' + JSON.stringify(r));

  // disabled -> nothing
  notify.saveSettings({ enabled: false });
  r = await run('2027-03-16T08:31:00-04:00'); ok(r.length === 0, 'disabled');
  console.log(`notify: ${n} assertions passed`);
})().catch((e) => { console.error(e); process.exit(1); });

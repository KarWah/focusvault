// Run: node test/rec.test.js  (uses a scratch data dir, never the real vault)
const assert = require('assert');
const R = require('../server/recurrence.js');
let n = 0; const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const N = R.normalize;
// monthly clamping, no drift
const m = N({ freq: 'monthly' });
eq(R.nextAfter(m, '2027-01-31', '2027-01-31'), '2027-02-28', 'jan31->feb28');
eq(R.nextAfter(m, '2027-01-31', '2027-02-28'), '2027-03-31', 'feb28->mar31');
eq(R.nextAfter(m, '2027-01-31', '2027-03-31'), '2027-04-30');
eq(R.nextAfter(m, '2028-01-31', '2028-01-31'), '2028-02-29', 'leap');
eq(R.expand(m, '2027-01-31', '2027-01-01', '2027-06-30'), ['2027-01-31','2027-02-28','2027-03-31','2027-04-30','2027-05-31','2027-06-30']);
eq(R.nextAfter(N({ freq: 'monthly', interval: 3 }), '2027-01-15', '2027-01-15'), '2027-04-15');
eq(R.nextAfter(N({ freq: 'monthly', interval: 3 }), '2027-01-15', '2027-05-01'), '2027-07-15');
// yearly incl. Feb 29
const y = N({ freq: 'yearly' });
eq(R.nextAfter(y, '2028-02-29', '2028-02-29'), '2029-02-28');
eq(R.nextAfter(y, '2028-02-29', '2031-03-01'), '2032-02-29');
eq(R.occursOn(y, '1990-06-05', '2027-06-05'), true);
eq(R.occursOn(y, '1990-06-05', '2027-06-06'), false);
// daily + interval
eq(R.nextAfter(N({ freq: 'daily' }), '2027-01-01', '2027-01-01'), '2027-01-02');
eq(R.nextAfter(N({ freq: 'daily', interval: 3 }), '2027-01-01', '2027-01-02'), '2027-01-04');
eq(R.nextAfter(N({ freq: 'daily', interval: 3 }), '2027-01-01', '2026-12-01'), '2027-01-01', 'before anchor');
// weekly multi-day (Mon & Thu); 2027-01-04 is Monday
const w = N({ freq: 'weekly', weekdays: [4, 1, 1] });
eq(w.weekdays, [1, 4]);
eq(R.nextAfter(w, '2027-01-04', '2027-01-04'), '2027-01-07');
eq(R.nextAfter(w, '2027-01-04', '2027-01-07'), '2027-01-11');
eq(R.expand(N({ freq: 'weekly', interval: 2, weekdays: [1, 4] }), '2027-01-04', '2027-01-01', '2027-01-31'), ['2027-01-04','2027-01-07','2027-01-18','2027-01-21']);
eq(R.nextAfter(N({ freq: 'weekly' }), '2027-01-06', '2027-01-06'), '2027-01-13', 'default weekday');
eq(R.nextAfter(N({ freq: 'weekly', interval: 2 }), '2027-01-06', '2027-01-14'), '2027-01-20');
// weekdays (Mon-Fri) across weekend
const wd = N({ freq: 'weekly', weekdays: [1,2,3,4,5] });
eq(R.nextAfter(wd, '2027-01-04', '2027-01-08'), '2027-01-11');
// until
const u = N({ freq: 'daily', until: '2027-01-03' });
eq(R.nextAfter(u, '2027-01-01', '2027-01-02'), '2027-01-03');
eq(R.nextAfter(u, '2027-01-01', '2027-01-03'), null);
// validation
for (const bad of [{ freq: 'hourly' }, { freq: 'daily', interval: 0 }, { freq: 'daily', weekdays: [1] }, { freq: 'weekly', weekdays: [7] }, { freq: 'weekly', weekdays: [] }, { freq: 'daily', until: '2027-02-30' }, [1], 'x'])
  assert.throws(() => N(bad), (e) => e.status === 400, JSON.stringify(bad)), n++;
eq(N(null), null); eq(N(undefined), undefined); eq(N({ freq: 'yearly', interval: '2' }), { freq: 'yearly', interval: 2 });
// timezone helpers
eq(R.zoneParts(new Date('2027-01-01T03:30:00Z'), 'America/New_York'), { date: '2026-12-31', time: '22:30', dow: 4 });
eq(R.zonedInstant('2027-07-01', '08:30', 'Europe/Oslo').toISOString(), '2027-07-01T06:30:00.000Z');
eq(R.zonedInstant('2027-01-01', '08:30', 'Europe/Oslo').toISOString(), '2027-01-01T07:30:00.000Z');
eq(R.zonedInstant('2027-03-14', '03:30', 'America/New_York').toISOString(), '2027-03-14T07:30:00.000Z', 'dst gap');
eq(R.validTimeZone('Nope/Zone'), false); eq(R.validTimeZone('Asia/Tokyo'), true);
console.log(`recurrence: ${n} assertions passed`);

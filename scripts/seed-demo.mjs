// Fill a FocusVault server with demo data (for screenshots and trying the app out).
// NEVER point this at your real data folder: it is meant for a scratch server.
//
//   FOCUSVAULT_DATA_DIR=~/.cache/focusvault-demo PORT=3998 node server/index.js &
//   node scripts/seed-demo.mjs http://127.0.0.1:3998 ~/.cache/focusvault-demo
//
// Vault password: "demo password". Needs ffmpeg (with SVG support) for the pictures and video.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { scenes } from './demo-scenes.mjs';

const [base, dataDir] = process.argv.slice(2);
if (!base || !dataDir) { console.error('usage: seed-demo.mjs <base-url> <data-dir>'); process.exit(1); }
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const real = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'focusvault');
if (path.resolve(dataDir) === real) { console.error('refusing to seed your real data folder'); process.exit(1); }

let cookie = '';
async function api(method, url, body) {
  const isForm = body instanceof FormData;
  const res = await fetch(base + '/api' + url, {
    method,
    headers: { ...(isForm ? {} : { 'Content-Type': 'application/json' }), ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${await res.text()}`);
  return res.json();
}

const pad = (n) => String(n).padStart(2, '0');
const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

// ---------- planner ----------
const todos = [
  { title: 'Finish the quarterly report', priority: 'high', category: 'work', dueDate: day(0), dueTime: '10:00', description: 'Charts for Q4 sales, send to Maria before lunch.' },
  { title: 'Dentist appointment', priority: 'medium', category: 'health', dueDate: day(0), dueTime: '14:30' },
  { title: 'Morning run', priority: 'medium', category: 'health', dueDate: day(0), dueTime: '07:30', recurrence: { freq: 'daily', interval: 1 } },
  { title: 'Buy groceries', priority: 'low', category: 'shopping', dueDate: day(0), description: 'Milk, eggs, coffee, tomatoes, basil' },
  { title: 'Pay the electricity bill', priority: 'high', category: 'personal', dueDate: day(-1) },
  { title: 'Team meeting: sprint planning', priority: 'high', category: 'work', dueDate: day(1), dueTime: '09:00' },
  { title: 'Water the plants', priority: 'low', category: 'personal', dueDate: day(1), recurrence: { freq: 'weekly', interval: 1, weekdays: [1, 4] } },
  { title: 'Book flights to Lisbon', priority: 'medium', category: 'personal', dueDate: day(2) },
  { title: 'Gym: strength training', priority: 'medium', category: 'health', dueDate: day(3), dueTime: '18:00', recurrence: { freq: 'weekly', interval: 1, weekdays: [2, 5] } },
  { title: 'Submit expense report', priority: 'high', category: 'work', dueDate: day(4) },
  { title: 'Pick up birthday cake for Anna', priority: 'medium', category: 'shopping', dueDate: day(5) },
  { title: 'Renew passport', priority: 'medium', category: 'other', dueDate: day(9) },
  { title: 'Sort out the photo backups', priority: 'low', category: 'personal' },
];
const created = [];
for (const t of todos) created.push(await api('POST', '/todos', t));
for (const t of [
  { title: "Reply to Sarah's email", priority: 'medium', category: 'work', dueDate: day(0) },
  { title: 'Stretch for 10 minutes', priority: 'low', category: 'health', dueDate: day(0) },
]) { const c = await api('POST', '/todos', t); await api('POST', `/todos/${c.id}/complete`, {}); }
await api('PUT', '/progress/top3', { ids: created.slice(0, 3).map((t) => t.id) });

for (const e of [
  { title: "Anna's birthday", date: day(6), type: 'birthday', recurrence: { freq: 'yearly', interval: 1 } },
  { title: 'Project proposal due', date: day(11), type: 'deadline' },
  { title: 'Dinner with friends', date: day(2), type: 'note' },
  { title: 'Concert', date: day(15), type: 'note' },
]) await api('POST', '/events', e);

// ---------- progress history (past completions, written straight into the scratch database) ----------
const db = new DatabaseSync(path.join(dataDir, 'vault.sqlite'));
const ins = db.prepare(`INSERT INTO todo_completions (todoId, title, occurrence, day, completedAt, xp, onTime)
  VALUES (?, ?, ?, ?, ?, ?, 1)`);
const perDay = [3, 5, 2, 4, 6, 0, 3, 4, 5, 2, 6, 4, 3, 5, 4, 2, 5, 6, 3, 4, 0, 5, 4, 3, 6, 5, 4];
const past = ['Send invoice', 'Morning run', 'Pay rent', 'Meal prep', 'Update CV', 'Prepare slides for Monday',
  'Yoga', 'Call grandma', 'Laundry', 'Clean the kitchen', 'Read 30 pages', 'Order a birthday present',
  'Reply to emails', 'Plan the weekend trip', 'Back up photos'];
perDay.forEach((n, i) => {
  const d = day(-(perDay.length - i));
  for (let k = 0; k < n; k++) ins.run(9000 + i * 10 + k, past[(i * 3 + k) % past.length], d, d, `${d}T${pad(8 + k * 2)}:15:00.000Z`, 10 + ((i + k) % 3) * 5);
});
db.close();

// ---------- vault ----------
// Pictures are illustrations drawn in SVG (scripts/demo-scenes.mjs) and rendered to JPEG by ffmpeg.
await api('POST', '/vault/setup', { password: 'demo password' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fv-demo-'));
const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
const files = [];
for (const [name, draw] of Object.entries(scenes)) {
  const svgFile = path.join(tmp, name.replace(/\.jpg$/, '.svg'));
  fs.writeFileSync(svgFile, draw());
  ff(['-i', svgFile, '-q:v', '3', path.join(tmp, name)]);
  files.push(path.join(tmp, name));
}
// A short slideshow video: a title card, then three of the pictures, with crossfades.
const title = path.join(tmp, 'title.jpg');
fs.writeFileSync(path.join(tmp, 'title.svg'), `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1067">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff7e5f"/><stop offset="1" stop-color="#6a3093"/></linearGradient></defs>
  <rect width="1600" height="1067" fill="url(#g)"/>
  <text x="800" y="520" font-family="sans-serif" font-size="130" font-weight="700" fill="#fff" text-anchor="middle">Summer 2026</text>
  <text x="800" y="620" font-family="sans-serif" font-size="54" fill="#fff" fill-opacity="0.8" text-anchor="middle">highlights</text></svg>`);
ff(['-i', path.join(tmp, 'title.svg'), '-q:v', '3', title]);
const clip = [title, ...['Beach day.jpg', 'Sunset over the lake.jpg', 'Mountain hike.jpg'].map((n) => path.join(tmp, n))];
const video = path.join(tmp, 'Summer highlights.mp4');
ff([...clip.flatMap((f) => ['-loop', '1', '-t', '2.5', '-i', f]), '-filter_complex',
  clip.map((_, i) => `[${i}]scale=960:640,setsar=1,format=yuv420p[s${i}]`).join(';')
  + ';[s0][s1]xfade=transition=fade:duration=0.6:offset=1.9[x1];[x1][s2]xfade=transition=fade:duration=0.6:offset=3.8[x2];[x2][s3]xfade=transition=fade:duration=0.6:offset=5.7[v]',
  '-map', '[v]', '-r', '24', '-pix_fmt', 'yuv420p', video]);
files.push(video);
const pdf = path.join(tmp, 'Lisbon trip itinerary.pdf');
execFileSync(process.execPath, [path.join(ROOT, 'test/fixtures/make-pdf.js'), pdf, 'Lisbon - Day',
  '08:30  Breakfast at the hotel|10:00  Tram 28 to Alfama|13:00  Lunch at Time Out Market|16:00  Belem Tower and pastries|20:00  Fado dinner in Bairro Alto']);
files.push(pdf);
fs.writeFileSync(path.join(tmp, 'Packing list.md'), '# Packing list\n\n- Passport\n- Chargers\n- Rain jacket\n- Camera\n');
files.push(path.join(tmp, 'Packing list.md'));

const fd = new FormData();
for (const f of files) fd.append('files', new Blob([fs.readFileSync(f)]), path.basename(f));
const up = await api('POST', '/vault/files', fd);
fs.rmSync(tmp, { recursive: true, force: true });
await api('POST', '/vault/lock', {});
console.log(`seeded ${created.length + 2} tasks, 4 calendar entries, ${perDay.reduce((a, b) => a + b, 0)} past completions, ${up.files?.length ?? files.length} vault files`);

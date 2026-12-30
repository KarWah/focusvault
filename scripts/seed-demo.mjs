// Fill a FocusVault server with demo data (for screenshots and trying the app out).
// NEVER point this at your real data folder: it is meant for a scratch server.
//
//   FOCUSVAULT_DATA_DIR=~/.cache/focusvault-demo PORT=3998 node server/index.js &
//   node scripts/seed-demo.mjs http://127.0.0.1:3998 ~/.cache/focusvault-demo
//
// Vault password: "demo password". Needs ffmpeg for the generated pictures and video.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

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
  { title: 'Review pull request for the sync engine', priority: 'high', category: 'work', dueDate: day(0), dueTime: '10:00' },
  { title: 'Write unit tests for blob encryption', priority: 'urgent', category: 'work', dueDate: day(0), dueTime: '14:30', description: 'Round trip, tampered chunk, wrong key.' },
  { title: 'Morning run', priority: 'medium', category: 'health', dueDate: day(0), dueTime: '07:30', recurrence: { freq: 'daily', interval: 1 } },
  { title: 'Buy groceries', priority: 'low', category: 'shopping', dueDate: day(0), description: 'Oat milk, coffee, tomatoes, basil' },
  { title: 'Call the dentist', priority: 'medium', category: 'personal', dueDate: day(-1) },
  { title: 'Plan sprint goals', priority: 'high', category: 'work', dueDate: day(1), dueTime: '09:00' },
  { title: 'Water the plants', priority: 'low', category: 'personal', dueDate: day(1), recurrence: { freq: 'weekly', interval: 1, weekdays: [1, 4] } },
  { title: 'Book train tickets', priority: 'medium', category: 'personal', dueDate: day(2) },
  { title: 'Gym: upper body', priority: 'medium', category: 'health', dueDate: day(3), dueTime: '18:00', recurrence: { freq: 'weekly', interval: 1, weekdays: [2, 5] } },
  { title: 'Submit expense report', priority: 'high', category: 'work', dueDate: day(4) },
  { title: 'Read: Designing Data-Intensive Applications, ch. 5', priority: 'low', category: 'personal', dueDate: day(5) },
  { title: 'Renew passport', priority: 'medium', category: 'other', dueDate: day(9) },
  { title: 'Clean up old branches', priority: 'low', category: 'work' },
];
const created = [];
for (const t of todos) created.push(await api('POST', '/todos', t));
for (const t of [
  { title: 'Reply to Alex about the offsite', priority: 'medium', category: 'work', dueDate: day(0) },
  { title: 'Stretch for 10 minutes', priority: 'low', category: 'health', dueDate: day(0) },
]) { const c = await api('POST', '/todos', t); await api('POST', `/todos/${c.id}/complete`, {}); }
await api('PUT', '/progress/top3', { ids: created.slice(0, 3).map((t) => t.id) });

for (const e of [
  { title: "Mum's birthday", date: day(6), type: 'birthday', recurrence: { freq: 'yearly', interval: 1 } },
  { title: 'Thesis draft due', date: day(11), type: 'deadline' },
  { title: 'Team offsite', date: day(2), type: 'note' },
  { title: 'Concert', date: day(15), type: 'note' },
]) await api('POST', '/events', e);

// ---------- progress history (past completions, written straight into the scratch database) ----------
const db = new DatabaseSync(path.join(dataDir, 'vault.sqlite'));
const ins = db.prepare(`INSERT INTO todo_completions (todoId, title, occurrence, day, completedAt, xp, onTime)
  VALUES (?, ?, ?, ?, ?, ?, 1)`);
const perDay = [3, 5, 2, 4, 6, 0, 3, 4, 5, 2, 6, 4, 3, 5, 4, 2, 5, 6, 3, 4, 0, 5, 4, 3, 6, 5, 4];
const past = ['Fix flaky upload test', 'Morning run', 'Pay electricity bill', 'Refactor session store', 'Meal prep',
  'Update CV', 'Code review: PDF viewer', 'Yoga', 'Call grandma', 'Write blog post draft', 'Clean the kitchen',
  'Deploy to staging', 'Read 30 pages', 'Order birthday present', 'Back up photos'];
perDay.forEach((n, i) => {
  const d = day(-(perDay.length - i));
  for (let k = 0; k < n; k++) ins.run(9000 + i * 10 + k, past[(i * 3 + k) % past.length], d, d, `${d}T${pad(8 + k * 2)}:15:00.000Z`, 10 + ((i + k) % 3) * 5);
});
db.close();

// ---------- vault ----------
// Pictures are generated by ffmpeg's gradients source; a fixed seed makes every run look the same.
await api('POST', '/vault/setup', { password: 'demo password' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fv-demo-'));
const ff = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
const pictures = [
  ['Dusk over the bay.jpg', 'gradients=s=1600x1067:c0=0x1d2b53:c1=0xff7a59:c2=0xffd166:x0=0:y0=0:x1=1600:y1=1067:nb_colors=3:seed=7'],
  ['Northern lights.jpg', 'gradients=s=1200x1600:c0=0x061a2b:c1=0x14b8a6:c2=0x7c3aed:nb_colors=3:type=radial:seed=14'],
  ['Studio backdrop.jpg', 'gradients=s=1600x1200:c0=0x2a1033:c1=0xd946ef:nb_colors=2:type=circular:seed=21'],
  ['Forest morning.jpg', 'gradients=s=1600x1067:c0=0x0f2e1d:c1=0x84cc16:c2=0xfef3c7:nb_colors=3:seed=28'],
  ['Ocean blue.jpg', 'gradients=s=1080x1350:c0=0x03045e:c1=0x00b4d8:c2=0x90e0ef:nb_colors=3:type=radial:seed=35'],
  ['Desert sand.jpg', 'gradients=s=1600x1067:c0=0x7c2d12:c1=0xfdba74:nb_colors=2:seed=42'],
  ['Spiral galaxy.jpg', 'gradients=s=1400x1400:c0=0x0b0f2e:c1=0x6366f1:c2=0xf0abfc:nb_colors=3:type=spiral:seed=49'],
  ['Lavender field.jpg', 'gradients=s=1200x1500:c0=0x312e81:c1=0xc4b5fd:c2=0xfce7f3:nb_colors=3:seed=56'],
  ['Ember.jpg', 'gradients=s=1600x1200:c0=0x450a0a:c1=0xf97316:c2=0xfde047:nb_colors=3:type=square:seed=63'],
];
const files = [];
for (const [name, src] of pictures) {
  const out = path.join(tmp, name);
  ff(['-f', 'lavfi', '-i', src, '-frames:v', '1', ...(name.endsWith('.jpg') ? ['-q:v', '3'] : []), out]);
  files.push(out);
}
const video = path.join(tmp, 'Fractal zoom.mp4');
ff(['-f', 'lavfi', '-i', 'mandelbrot=s=640x480:rate=24', '-t', '4', '-pix_fmt', 'yuv420p', video]);
files.push(video);
const extra = path.join(tmp, 'Sunrise.jpg');
ff(['-f', 'lavfi', '-i', 'gradients=s=1600x1067:c0=0xfb7185:c1=0x1e1b4b:x0=800:y0=1067:x1=800:y1=0:nb_colors=2:seed=70', '-frames:v', '1', '-q:v', '3', extra]);
files.push(extra);
const pdf = path.join(tmp, 'Trip itinerary.pdf');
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

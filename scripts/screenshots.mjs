// Take the README screenshots from a server filled by scripts/seed-demo.mjs (headless Chrome).
//   node scripts/screenshots.mjs http://127.0.0.1:3998 docs/screenshots
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [base, outDir] = process.argv.slice(2);
if (!base || !outDir) { console.error('usage: screenshots.mjs <base-url> <out-dir>'); process.exit(1); }
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'fv-shots-'));
const PORT = 9376;
const chrome = spawn('/usr/bin/google-chrome-stable', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--hide-scrollbars', '--force-color-profile=srgb', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => { chrome.kill(); fs.rmSync(profile, { recursive: true, force: true }); });

let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((x) => x.type === 'page'); } catch { /* not up yet */ }
}
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { pending.get(d.id)?.(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
// JPEG for the vault shots: their gradient pictures make PNGs several times larger.
const shot = async (name, { jpeg = false } = {}) => {
  const r = await send('Page.captureScreenshot', jpeg ? { format: 'jpeg', quality: 88 } : { format: 'png' });
  const file = `${name}.${jpeg ? 'jpg' : 'png'}`;
  fs.writeFileSync(path.join(outDir, file), Buffer.from(r.result.data, 'base64'));
  console.log('saved', file);
};
// Click the innermost visible element whose own text is exactly `text`.
const clickText = async (text, within = 'body') => {
  const ok = await ev(`(()=>{const els=[...document.querySelectorAll(${JSON.stringify(within)}+' *')].filter(e=>e.offsetParent&&e.textContent.trim()===${JSON.stringify(text)});
    const el=els.at(-1); if(!el) return false; (el.closest('button,a,[role=button],[role=tab],li')||el).click(); return true;})()`);
  if (!ok) throw new Error(`no element with text "${text}"`);
  await sleep(700);
};
const unlockVault = async (open) => {
  await open();
  await sleep(600);
  await ev(`(()=>{const i=document.querySelector('[role=dialog] input[type=password]');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
    set.call(i,'demo password');i.dispatchEvent(new Event('input',{bubbles:true}));i.form.requestSubmit();})()`);
  await sleep(2500);
};

const key = (k, code, vk) => send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk });
// Open a vault file by name: look up its id through the API (the page holds the session cookie), click its card.
const openFile = async (name) => {
  const ok = await ev(`(async()=>{const r=await (await fetch('/api/vault/files')).json();const f=(r.files||r).find(x=>x.name===${JSON.stringify(name)});
    const el=f&&document.querySelector('[data-id="'+f.id+'"]'); if(!el) return false; el.click(); return true;})()`);
  if (!ok) throw new Error(`file not found: ${name}`);
  await sleep(1800);
};
const longPress = async (sel) => {
  const [x, y] = await ev(`(()=>{const b=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()`);
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await sleep(900);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};

await send('Page.enable'); await send('Runtime.enable');

// ---------- desktop ----------
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: `${base}/` }); await sleep(2000);
await shot('desktop-today');
await clickText('Upcoming'); await shot('desktop-upcoming');
await clickText('Progress'); await sleep(600); await shot('desktop-progress');
await clickText('Today');
await unlockVault(() => send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'L', code: 'KeyL', modifiers: 2 | 8, windowsVirtualKeyCode: 76 }));
await shot('desktop-vault', { jpeg: true });
await openFile('Lisbon trip itinerary.pdf'); await sleep(800); await shot('desktop-pdf');
await key('Escape', 'Escape', 27); await sleep(600);

// ---------- phone ----------
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setTouchEmulationEnabled', { enabled: true });
await send('Page.navigate', { url: `${base}/` }); await sleep(2000);
await shot('phone-today');
await unlockVault(() => longPress('.fv-brand'));
await shot('phone-vault', { jpeg: true });

// ---------- social preview (GitHub Settings -> Social preview, 1280x640) ----------
await send('Emulation.setTouchEmulationEnabled', { enabled: false });
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 640, deviceScaleFactor: 1, mobile: false });
const today = fs.readFileSync(path.join(outDir, 'desktop-today.png')).toString('base64');
const card = `<!doctype html><html><body style="margin:0;width:1280px;height:640px;overflow:hidden;background:radial-gradient(circle at 15% 20%,#262350,#0c0c0e 60%);font-family:Inter,system-ui,sans-serif;color:#ededef">
  <div style="position:absolute;left:72px;top:150px;width:470px">
    <div style="font-size:76px;font-weight:700;letter-spacing:-2px">FocusVault</div>
    <div style="font-size:29px;line-height:1.35;color:#b4b4bd;margin-top:18px">Self-hosted todo list &amp; calendar with an encrypted file vault</div>
    <div style="margin-top:34px;display:flex;gap:10px;flex-wrap:wrap;font-size:18px">
      ${['AES-256-GCM', 'PWA', 'Node + React', 'Self-hosted'].map((t) => `<span style="padding:7px 14px;border-radius:999px;background:#ffffff14;border:1px solid #ffffff22">${t}</span>`).join('')}
    </div>
  </div>
  <img src="data:image/png;base64,${today}" style="position:absolute;left:600px;top:70px;width:900px;border-radius:14px;border:1px solid #ffffff22;box-shadow:0 30px 80px #000c">
</body></html>`;
await send('Page.navigate', { url: 'data:text/html;base64,' + Buffer.from(card).toString('base64') }); await sleep(800);
await shot('social-preview');

ws.close();
process.exit(0);

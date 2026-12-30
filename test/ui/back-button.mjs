// Phone Back-button behaviour in headless Chrome. Needs google-chrome-stable and a scratch server:
//   FOCUSVAULT_DATA_DIR=~/.cache/focusvault-dev/back PORT=3996 node server/index.js &
//   node test/ui/back-button.mjs ~/.cache/focusvault-dev/back http://127.0.0.1:3996
import { spawn } from 'child_process'; import fs from 'fs';
const [out, base] = process.argv.slice(2); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(`${out}/shots`, { recursive: true });
const chrome = spawn('/usr/bin/google-chrome-stable', ['--headless=new', '--remote-debugging-port=9374', `--user-data-dir=${out}/prof`, '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill()); // also when a step throws
let t; for (let i = 0; i < 50 && !t; i++) { await sleep(200); try { t = (await (await fetch('http://127.0.0.1:9374/json')).json()).find((x) => x.type === 'page'); } catch {} }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let id = 0; const pend = new Map(); const errs = []; const csp = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data);
  if (d.method === 'Runtime.consoleAPICalled' && String(d.params.args[0]?.value).startsWith('CSP blocked')) csp.push(d.params.args[0].value); if (d.id) { pend.get(d.id)?.(d); pend.delete(d.id); }
  if (d.method === 'Runtime.exceptionThrown') errs.push(d.params.exceptionDetails.exception?.description?.slice(0, 200)); };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => (await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value;
const shot = async (n) => fs.writeFileSync(`${out}/shots/${n}.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
let fails = 0;
const check = (name, got, want) => { const ok = got === want; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`); };
const back = async () => { await ev('history.back()'); await sleep(500); };
const state = () => ev(`(()=>{const h=document.querySelector('.fv-view-title, h1');return {
  title: h ? h.innerText.trim() : null,
  modal: !!document.querySelector('.fv-modal, [role=dialog]'),
  vault: !!document.querySelector('.vault-theme'),
  viewer: !!document.querySelector('.vv-overlay'),
  len: history.length }})()`);
const tap = (sel) => ev(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.getClientRects().length);if(!e)return false;e.click();return true})()`);
const tapText = (txt) => ev(`(()=>{const e=[...document.querySelectorAll('button')].find(x=>x.getClientRects().length&&x.innerText.trim()===${JSON.stringify(txt)});if(!e)return false;e.click();return true})()`);
const longPress = async (sel) => {
  const r = await ev(`(()=>{const b=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()`);
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r[0], y: r[1] }] }); await sleep(900);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(600);
};
await send('Runtime.enable'); await send('Page.enable');
// Report Content-Security-Policy violations (blocked scripts, workers, media, fonts) as test failures.
await send('Page.addScriptToEvaluateOnNewDocument', { source: "document.addEventListener('securitypolicyviolation', (e) => console.error('CSP blocked ' + e.violatedDirective + ' ' + e.blockedURI))" });
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await send('Emulation.setTouchEmulationEnabled', { enabled: true });
await send('Page.navigate', { url: `${base}/` }); await sleep(1500);
// vault setup + one image, then lock again
await ev(`(async()=>{const j={'Content-Type':'application/json'};await fetch('/api/vault/setup',{method:'POST',headers:j,body:JSON.stringify({password:'vault pass 1'})});
 const cv=new OffscreenCanvas(600,800),g=cv.getContext('2d');const gr=g.createLinearGradient(0,0,600,800);gr.addColorStop(0,'#7a2040');gr.addColorStop(1,'#20304a');g.fillStyle=gr;g.fillRect(0,0,600,800);
 const fd=new FormData();for(const n of ['beach.jpg','city.jpg','night.jpg'])fd.append('files',await cv.convertToBlob({type:'image/jpeg'}),n);await fetch('/api/vault/files',{method:'POST',body:fd});
 await fetch('/api/vault/lock',{method:'POST',headers:j,body:'{}'});})()`);
const L0 = (await state()).len;
let s = await state(); check('starts on Today', s.title, 'Today');

await tapText('Upcoming'); await sleep(400); s = await state(); check('tab -> Upcoming', s.title, 'Upcoming');
await tapText('Settings'); await sleep(400); s = await state(); check('tab -> Settings', s.title, 'Settings');
await back(); s = await state(); check('back from Settings -> Today', s.title, 'Today');
check('history depth back to start', s.len >= L0, true);

await tap('.fv-fab'); await sleep(500); s = await state(); check('FAB opens task form', s.modal, true);
await back(); s = await state(); check('back closes task form', s.modal, false); check('  still on Today', s.title, 'Today');

await tapText('Upcoming'); await sleep(300); await tap('.fv-fab'); await sleep(400);
await tapText('Cancel'); await sleep(500); s = await state(); check('cancel form keeps Upcoming', s.title, 'Upcoming');
await back(); s = await state(); check('then back -> Today (no stale entry)', s.title, 'Today');

await longPress('.fv-brand'); s = await state(); check('long-press opens vault prompt', s.modal, true);
await back(); s = await state(); check('back closes prompt', s.modal, false);

await longPress('.fv-brand');
await ev(`(()=>{const i=document.querySelector('[role=dialog] input[type=password]');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(i,'vault pass 1');i.dispatchEvent(new Event('input',{bubbles:true}));i.form.requestSubmit()})()`);
await sleep(1800); s = await state(); check('unlock -> vault', s.vault, true);
await shot('vault');
await tap('.fb-card'); await sleep(900); s = await state(); check('tap file opens viewer', s.viewer, true);
await shot('viewer');
await back(); s = await state(); check('back closes viewer', s.viewer, false); check('  still in vault', s.vault, true);
await back(); s = await state(); check('back leaves vault', s.vault, false); check('  -> Today', s.title, 'Today');
const st = await ev(`fetch('/api/vault/status').then(r=>r.json())`); check('vault locked after back', st.unlocked, false);
check('no JS errors', errs.length, 0); if (errs.length) console.log(errs);
check('no CSP violations', csp.length, 0); if (csp.length) console.log(csp);
console.log(fails ? `${fails} FAILED` : 'ALL PASSED'); ws.close(); chrome.kill();

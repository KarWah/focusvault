// In-app PDF reader in headless Chrome (phone + desktop). Needs google-chrome-stable and a scratch server:
//   node test/fixtures/make-pdf.js /tmp/x.pdf; FOCUSVAULT_DATA_DIR=~/.cache/focusvault-dev/pdf PORT=3997 node server/index.js &
//   node test/ui/pdf-viewer.mjs ~/.cache/focusvault-dev/pdf http://127.0.0.1:3997 /tmp/x.pdf
import { spawn } from 'child_process'; import fs from 'fs';
const [out, base, pdfPath] = process.argv.slice(2); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(`${out}/shots`, { recursive: true });
const chrome = spawn('/usr/bin/google-chrome-stable', ['--headless=new', '--remote-debugging-port=9375', `--user-data-dir=${out}/prof`, '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill()); // also when a step throws
let t; for (let i = 0; i < 50 && !t; i++) { await sleep(200); try { t = (await (await fetch('http://127.0.0.1:9375/json')).json()).find((x) => x.type === 'page'); } catch {} }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let id = 0; const pend = new Map(); const errs = []; const csp = []; const net = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data);
  if (d.method === 'Runtime.consoleAPICalled' && String(d.params.args[0]?.value).startsWith('CSP blocked')) csp.push(d.params.args[0].value); if (d.id) { pend.get(d.id)?.(d); pend.delete(d.id); }
  if (d.method === 'Runtime.exceptionThrown') errs.push(d.params.exceptionDetails.exception?.description?.slice(0, 200));
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errs.push('console: ' + d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200));
  if (d.method === 'Network.responseReceived' && /content|pdf|worker/.test(d.params.response.url)) net.push(`${d.params.response.status} ${d.params.response.url.replace(/.*\/(api|js|assets)/, '/$1').slice(0, 60)} ${d.params.response.headers['Content-Type'] || d.params.response.headers['content-type']}`);
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => (await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value;
const shot = async (n) => fs.writeFileSync(`${out}/shots/${n}.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
await send('Runtime.enable'); await send('Page.enable');
// Report Content-Security-Policy violations (blocked scripts, workers, media, fonts) as test failures.
await send('Page.addScriptToEvaluateOnNewDocument', { source: "document.addEventListener('securitypolicyviolation', (e) => console.error('CSP blocked ' + e.violatedDirective + ' ' + e.blockedURI))" }); await send('Network.enable');
const b64 = fs.readFileSync(pdfPath).toString('base64');
await send('Page.navigate', { url: `${base}/` }); await sleep(1200);
await ev(`(async()=>{const j={'Content-Type':'application/json'};await fetch('/api/vault/setup',{method:'POST',headers:j,body:JSON.stringify({password:'vault pass 1'})});
 const bin=Uint8Array.from(atob('${b64}'),c=>c.charCodeAt(0));const fd=new FormData();fd.append('files',new Blob([bin],{type:'application/pdf'}),'Lease agreement.pdf');
 await fetch('/api/vault/files',{method:'POST',body:fd});})()`);
let fails = 0; const check = (n, ok, info = '') => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${n} ${info}`); };
for (const [label, w, h, mob] of [['phone', 390, 844, true], ['desk', 1366, 860, false]]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mob ? 2.6 : 1, mobile: mob });
  await send('Page.navigate', { url: `${base}/` }); await sleep(1200);
  await ev(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'L',code:'KeyL',ctrlKey:true,shiftKey:true}))`); await sleep(1500);
  await ev(`[...document.querySelectorAll('.fb-card')][0]?.click()`); await sleep(3000);
  const r = await ev(`(()=>{const cs=[...document.querySelectorAll('.vv-pdf-page-box canvas')];
    const painted=cs.filter(c=>{if(!c.width)return false;const d=c.getContext('2d').getImageData(Math.floor(c.width*0.3),Math.floor(c.height*0.2),1,1).data;return d[0]>150&&d[1]<120});
    return {pages:cs.length,painted:painted.length,bar:document.querySelector('.vv-pdf-page')?.innerText, w:cs[0]?.style.width}})()`);
  check(`${label}: 3 page boxes`, r.pages === 3, JSON.stringify(r));
  check(`${label}: first pages rendered (red banner pixel)`, r.painted >= 2);
  check(`${label}: page indicator`, r.bar === '1 / 3');
  await shot(`${label}-pdf`);
  await ev(`document.querySelector('.vv-pdf-bar button[aria-label="Zoom in"]').click()`); await sleep(1200);
  const z = await ev(`document.querySelector('.vv-pdf-page-box').style.width`); check(`${label}: zoom in grows page`, parseFloat(z) > parseFloat(r.w), `${r.w} -> ${z}`);
  await ev(`(()=>{const s=document.querySelector('.vv-pdf-scroll');s.scrollTop=s.scrollHeight})()`); await sleep(1500);
  check(`${label}: indicator follows scroll`, (await ev(`document.querySelector('.vv-pdf-page').innerText`)) === '3 / 3');
  await shot(`${label}-pdf-end`);
}
check('no JS errors', errs.length === 0, errs.join(' | '));
console.log(net.slice(0, 8).join('\n'));
check('no CSP violations', csp.length === 0, csp.join(' | '));
console.log(fails ? `${fails} FAILED` : 'ALL PASSED'); ws.close(); chrome.kill();

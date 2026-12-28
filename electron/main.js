// FocusVault desktop shell.
//
// A deliberately thin wrapper around the local FocusVault server (server/index.js):
// one window pointing at http://127.0.0.1:PORT, a tray icon, single-instance, and
// SIGUSR1 to toggle the window (used by the Hyprland keybind). No business logic,
// no sqlite/ffmpeg/express here.
//
// Memory: hiding/closing the window *destroys* it so the renderer process is freed;
// only the (small) main process and the tray stay alive. Showing recreates the window.

'use strict';

const { app, BrowserWindow, Menu, Tray, nativeImage, shell, screen, session } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const PORT = Number(process.env.PORT) || 3000;
const SERVER_URL = `http://127.0.0.1:${PORT}`;
const SERVER_ORIGIN = new URL(SERVER_URL).origin;
const DEVTOOLS = process.env.FOCUSVAULT_DEVTOOLS === '1';
const RETRY_MS = 3000;
const BG_COLOR = '#18191c';

const RUNTIME_DIR = process.env.XDG_RUNTIME_DIR || os.tmpdir();
const PID_FILE = path.join(RUNTIME_DIR, 'focusvault-shell.pid');

let win = null;
let tray = null;
let retryTimer = null;
let quitting = false;

// Keep Chromium's profile (cache, cookies, window state) out of the server's data dir
// (~/.config/focusvault), which Electron would otherwise pick from package.json "name".
// Must happen before the single-instance lock, which lives in userData.
app.setPath('userData', path.join(app.getPath('appData'), 'focusvault-shell'));

// ---------------------------------------------------------------------------
// Single instance: a second launch just shows/focuses the existing window.
// ---------------------------------------------------------------------------
if (!app.requestSingleInstanceLock()) {
  app.quit();
  // Stop executing the rest of this file in the duplicate instance.
  return;
}

if (process.env.FOCUSVAULT_NO_GPU === '1') app.disableHardwareAcceleration();

app.on('second-instance', () => showWindow());

// ---------------------------------------------------------------------------
// Window bounds persistence (tiny JSON file in userData)
// ---------------------------------------------------------------------------
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');

function loadBounds() {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    if (!s || typeof s.width !== 'number' || typeof s.height !== 'number') return null;
    // Only reuse x/y if they're still on a connected display.
    if (typeof s.x === 'number' && typeof s.y === 'number') {
      const area = screen.getDisplayMatching(s).workArea;
      const visible = s.x < area.x + area.width && s.x + s.width > area.x &&
        s.y < area.y + area.height && s.y + s.height > area.y;
      if (!visible) { delete s.x; delete s.y; }
    }
    return s;
  } catch (_) {
    return null;
  }
}

function saveBounds(w) {
  try {
    const b = w.getNormalBounds();
    const data = { ...b, maximized: w.isMaximized() };
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
    fs.writeFileSync(stateFile(), JSON.stringify(data));
  } catch (_) { /* not critical */ }
}

// ---------------------------------------------------------------------------
// Server reachability + offline page
// ---------------------------------------------------------------------------
function probeServer(timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get(`${SERVER_URL}/api/client`, { timeout: timeoutMs }, (res) => {
      res.resume();
      resolve(res.statusCode > 0 && res.statusCode < 500);
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function offlinePage(detail) {
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>FocusVault</title>
<style>
  html,body{height:100%;margin:0;background:${BG_COLOR};color:#f8f9fa;font-family:Inter,system-ui,sans-serif}
  body{display:flex;align-items:center;justify-content:center}
  .box{max-width:440px;padding:32px;text-align:center}
  h1{font-size:20px;margin:0 0 12px}
  p{color:#ced4da;line-height:1.5;margin:0 0 8px}
  code{background:#343a40;padding:2px 6px;border-radius:4px;color:#f8f9fa}
  small{color:#868e96;display:block;margin-top:12px}
  button{margin-top:20px;background:#4dabf7;color:#18191c;border:0;border-radius:8px;padding:10px 22px;font-size:15px;font-weight:600;cursor:pointer}
  button:hover{background:#339af0}
</style></head><body><div class="box">
  <h1>FocusVault server is not reachable</h1>
  <p>Could not connect to <code>${escapeHtml(SERVER_URL)}</code>.</p>
  <p>Start it with <code>systemctl --user start focusvault</code> or <code>npm run server</code>.</p>
  <button onclick="location.href=${escapeHtml(JSON.stringify(SERVER_URL + '/'))}">Retry</button>
  <small>Retrying automatically every ${RETRY_MS / 1000} seconds…${detail ? '<br>' + escapeHtml(detail) : ''}</small>
</div></body></html>`;
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
}

function stopRetry() {
  if (retryTimer) { clearInterval(retryTimer); retryTimer = null; }
}

function startRetry() {
  if (retryTimer) return;
  retryTimer = setInterval(async () => {
    if (!win || win.isDestroyed()) { stopRetry(); return; }
    if (await probeServer()) {
      stopRetry();
      if (win && !win.isDestroyed()) win.loadURL(SERVER_URL + '/');
    }
  }, RETRY_MS);
}

function showOffline(detail) {
  if (!win || win.isDestroyed()) return;
  win.loadURL(offlinePage(detail)).catch(() => {});
  startRetry();
}

async function loadApp() {
  if (!win || win.isDestroyed()) return;
  if (await probeServer()) {
    win.loadURL(SERVER_URL + '/').catch(() => { /* did-fail-load handles it */ });
  } else {
    showOffline();
  }
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------
function isAppUrl(url) {
  try { return new URL(url).origin === SERVER_ORIGIN; } catch (_) { return false; }
}

function createWindow() {
  const saved = loadBounds();
  win = new BrowserWindow({
    width: saved?.width || 1280,
    height: saved?.height || 860,
    x: saved?.x,
    y: saved?.y,
    minWidth: 360,
    minHeight: 480,
    show: false,
    title: 'FocusVault',
    icon: iconPath(),
    backgroundColor: BG_COLOR,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      devTools: DEVTOOLS,
    },
  });
  if (saved?.maximized) win.maximize();

  const wc = win.webContents;

  win.once('ready-to-show', () => {
    if (!win) return;
    win.show();
    win.focus();
  });

  // External links → default browser.
  wc.setWindowOpenHandler(({ url }) => {
    if (!isAppUrl(url) && /^(https?|mailto):/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (event, url) => {
    if (isAppUrl(url) || url.startsWith('data:')) return;
    event.preventDefault();
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
  });

  wc.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 /* ERR_ABORTED */) return;
    if (isAppUrl(validatedURL)) showOffline(`${errorDescription} (${errorCode})`);
  });

  wc.on('render-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit') return;
    console.error('[shell] renderer gone:', details.reason);
    // Recreate on next show rather than looping on a crashing renderer.
    if (win && !win.isDestroyed()) win.destroy();
  });

  if (DEVTOOLS) wc.openDevTools({ mode: 'detach' });

  win.on('close', () => {
    if (win && !win.isDestroyed()) saveBounds(win);
  });
  win.on('closed', () => {
    stopRetry();
    win = null;
  });

  loadApp();
}

function showWindow() {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    return;
  }
  createWindow();
}

// "Hide" = destroy the window to free the renderer. Main process + tray stay alive.
function hideWindow() {
  if (win && !win.isDestroyed()) win.close();
}

function toggleWindow() {
  if (win && !win.isDestroyed() && win.isVisible() && win.isFocused()) hideWindow();
  else showWindow();
}

function quit() {
  quitting = true;
  app.quit();
}

// ---------------------------------------------------------------------------
// Tray
// ---------------------------------------------------------------------------
function iconPath() {
  const candidates = [
    path.join(__dirname, '..', 'build', 'icon.png'),
    path.join(__dirname, '..', 'public', 'icons', 'icon-192.png'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function trayIconPath() {
  const candidates = [
    path.join(__dirname, '..', 'build', 'icon.png'),
    path.join(__dirname, '..', 'public', 'icons', 'tray.png'),
    path.join(__dirname, '..', 'public', 'icons', 'icon-192.png'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function createTray() {
  const p = trayIconPath();
  let image = p ? nativeImage.createFromPath(p) : nativeImage.createEmpty();
  if (!image.isEmpty()) image = image.resize({ width: 22, height: 22 });
  try {
    tray = new Tray(image);
  } catch (err) {
    console.warn('[shell] tray unavailable:', err.message);
    return;
  }
  tray.setToolTip('FocusVault');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show', click: showWindow },
    { label: 'Hide', click: hideWindow },
    { type: 'separator' },
    { label: 'Quit', click: quit },
  ]));
  tray.on('click', toggleWindow);
}

// ---------------------------------------------------------------------------
// PID file (used by toggle-focusvault.sh to send SIGUSR1)
// ---------------------------------------------------------------------------
function writePidFile() {
  try { fs.writeFileSync(PID_FILE, String(process.pid)); } catch (err) {
    console.warn('[shell] could not write pid file:', err.message);
  }
}

function removePidFile() {
  try {
    if (fs.readFileSync(PID_FILE, 'utf8').trim() === String(process.pid)) fs.unlinkSync(PID_FILE);
  } catch (_) { /* ignore */ }
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------
process.on('SIGUSR1', () => toggleWindow());
process.on('SIGTERM', quit);
process.on('SIGINT', quit);

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);

  // Only allow the few permissions the UI can use; deny everything else.
  const allowed = new Set(['clipboard-sanitized-write', 'fullscreen']);
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(allowed.has(permission) && isAppUrl(details.requestingUrl || wc.getURL()));
  });

  writePidFile();
  createTray();
  createWindow();
});

// Keep running in the tray when the window is closed (that's how we free the renderer).
app.on('window-all-closed', () => {
  if (quitting) app.quit();
});

app.on('before-quit', () => { quitting = true; });
app.on('will-quit', removePidFile);
process.on('exit', removePidFile);

# FocusVault

A todo list + calendar with a hidden, encrypted file vault. It runs as a small local Node
server. You can open it in the desktop window (Electron), in any browser on this PC, or on your
phone and other computers over Tailscale, where it can be installed as an app (PWA).

```
┌──────────────┐  http://127.0.0.1:3000   ┌──────────────────────────────┐
│ Electron     │ ───────────────────────▶ │ server/ (Node, systemd user) │
│ shell (tray) │                          │  /api  + serves dist/        │
└──────────────┘                          │  node:sqlite, ffmpeg-static  │
┌──────────────┐  https://<host>.<tailnet>.ts.net (tailscale serve)  │
│ Phone / other│ ───────────────────────▶ │  data: ~/.config/focusvault  │
│ PC (PWA)     │                          └──────────────────────────────┘
└──────────────┘
```

- **`server/`**: the backend. Express 5 and the built-in `node:sqlite` (no native modules).
  It listens on `127.0.0.1:3000` only, serves the built UI from `dist/` and the API under `/api`.
  It also sends reminders with Web Push.
- **`src/`**: the React UI, built by webpack into `dist/`. It talks to the backend only through `src/api.js`.
- **`electron/main.js`**: a thin desktop window with a tray icon. It contains no app logic.
  When you hide or close the window, the window is destroyed to free its memory. The tray stays.

See `docs/API.md` for the API contract.

## Requirements

- Node **22.5+** (v26 recommended). The server uses `node:sqlite`.
- Linux. These notes are for Arch + Hyprland, but nothing here is Hyprland-specific except the keybind.
- Optional: Tailscale, to reach the app from your phone and other devices.

## Install & build

```bash
npm install
npm run build          # production UI build into dist/
```

## Run

```bash
npm run server                 # = node server/index.js, http://127.0.0.1:3000
./start-focusvault.sh          # builds dist/ if missing, then runs the server in the foreground
./start-focusvault.sh --shell  # same, and opens the desktop window once the server answers
./start-focusvault.sh --rebuild
```

Open http://127.0.0.1:3000 in a browser, or use the desktop shell.

### UI development

```bash
npm run server     # terminal 1: the API on :3000
npm run dev:ui     # terminal 2: webpack dev server on http://127.0.0.1:8080, /api proxied to :3000
```

Only use the dev server while you are working on the UI. For everyday use, run the production
build served by the server: it uses far less memory.

## Desktop shell

```bash
npm run electron                 # or: ./toggle-focusvault.sh
```

- Single instance. Launching it a second time shows the existing window.
- It loads `http://127.0.0.1:${PORT:-3000}`. If the server is down, it shows a small error page
  with a **Retry** button and keeps retrying every 3 s.
- Tray menu: Show / Hide / Quit. The tray icon needs a StatusNotifier host, such as Waybar's `tray` module.
  Without one, use the keybind.
- **Hide destroys the window** to free the renderer process. Only the small main process stays
  running, and showing the window again recreates it. You stay logged in to the vault because
  the session cookie lives in the main process.
- `SIGUSR1` toggles the window. The shell writes its PID to `$XDG_RUNTIME_DIR/focusvault-shell.pid`.
- Window size and position are saved in `~/.config/focusvault-shell/window-state.json`.
- Environment variables: `PORT`, `FOCUSVAULT_DEVTOOLS=1` (enable DevTools),
  `FOCUSVAULT_NO_GPU=1` (turn off GPU acceleration, which can save memory on some setups).

### Hyprland keybind

`install-service.sh` installs `~/.local/bin/toggle-focusvault.sh`. If the shell is running, the
script sends it `SIGUSR1`. Otherwise it starts the shell in the background (log:
`~/.local/state/focusvault/shell.log`).

```ini
# ~/.config/hypr/hyprland.conf
bind = SUPER, B, exec, ~/.local/bin/toggle-focusvault.sh
```

## Run the server as a systemd user service

```bash
./install-service.sh
```

This installs `~/.config/systemd/user/focusvault.service` and the toggle script. It does **not**
enable or start anything. When you want it:

```bash
systemctl --user daemon-reload
systemctl --user start focusvault        # start now
systemctl --user enable focusvault       # optional: start on login
journalctl --user -u focusvault -f       # logs
systemctl --user disable --now focusvault
```

To have every push to `main` deployed automatically (build, test, switch, health check, rollback),
see **Auto-deploy** in [docs/DEPLOY.md](docs/DEPLOY.md).

The unit runs only the headless server (`node server/index.js`) with `NODE_ENV=production`,
`NODE_OPTIONS=--max-old-space-size=192`, `MemoryHigh=300M`, `MemoryMax=450M`,
`Restart=on-failure` and `RestartSec=5`. The desktop shell is not part of the service. Start it
from the keybind when you need it.

## Phone & other computers (Tailscale)

The server only listens on localhost. `tailscale serve` publishes it as HTTPS to **your tailnet
only**. It is not exposed to the internet: no port forwarding or ngrok is needed.

```bash
sudo pacman -S tailscale
sudo systemctl enable --now tailscaled
sudo tailscale up
tailscale serve --bg 3000
tailscale serve status        # shows https://<host>.<tailnet>.ts.net
```

Install Tailscale on your phone and other computers and sign in with the same account. Then open
`https://<host>.<tailnet>.ts.net`:

- **Phone**: in the browser menu, use *Add to Home Screen* (iOS Safari: Share → Add to Home Screen).
  It then opens full screen like a native app.
- **Other computers**: use it in the browser to upload, view and download vault files. You can
  also install it as an app from the browser's install button.

If you see "Host not allowed", the server rejected an unknown `Host` header. Hostnames ending in
`*.ts.net` and localhost are allowed by default. Add others with `FOCUSVAULT_ALLOWED_HOSTS=a,b`.

To stop sharing: `tailscale serve --https=443 off` (or `tailscale serve reset`).

## Notifications

The server sends reminders and daily nudges as **Web Push** to every device that turned them
on. They arrive as normal system notifications (on Android with Done / Snooze buttons), even when
the app is closed. The laptop running FocusVault must be on and online to send them.

1. Open the app over the Tailscale **https** URL (push needs a secure context).
2. On iOS, add the app to the Home Screen first and open it from there (iOS 16.4+).
3. Settings → Notifications → enable push on that device, then press **Test**.

Push is not used inside the Electron shell.

## Data & backups

Everything is stored in `~/.config/focusvault` (override with `FOCUSVAULT_DATA_DIR`):

| Path | Contents |
|---|---|
| `vault.sqlite` | todos, events, settings, file metadata (encrypted keys) |
| `vault_blobs/` | encrypted file contents and thumbnails |
| `uploads-tmp/` | upload staging (safe to delete while the server is stopped) |

The Electron shell keeps its Chromium profile separately in `~/.config/focusvault-shell`. You
don't need to back that folder up.

**Backup:** stop the server, or make sure nothing is writing, then copy the whole folder:

```bash
systemctl --user stop focusvault
tar czf focusvault-backup-$(date +%F).tgz -C ~/.config focusvault
systemctl --user start focusvault
```

Vault files are encrypted with a key derived from your vault password. A backup is useless
without the password, and **a lost password cannot be recovered**.

## Security model

- The server binds to `127.0.0.1` only. Other devices can reach it only through `tailscale serve`,
  so only devices logged in to your tailnet can connect. Tailscale provides the HTTPS.
- A `Host` header allowlist blocks DNS-rebinding attacks from web pages open in a local browser.
- Cross-site requests are refused: any POST/PUT/PATCH/DELETE to `/api` whose `Sec-Fetch-Site`
  (or, in older browsers, `Origin`) is not this app gets a 403, so a page on another site cannot
  change todos through your browser.
- A strict Content-Security-Policy allows scripts only from the app itself. API responses carry
  `default-src 'none'; sandbox`, so a decrypted vault file opened directly in a tab cannot run
  anything.
- Todos, calendar and notification settings need no password, because only your own devices can
  reach the server. The **vault** needs the vault password. It creates an HttpOnly, SameSite=Strict
  session cookie that expires after 12 h of inactivity. Wrong passwords are rate-limited. Hidden
  files also need a 4-digit PIN.
- File contents are encrypted at rest (AES-256-GCM).
- The local file picker and import-from-path work only for requests coming straight from this PC,
  never through Tailscale.
- The service worker never caches `/api/*`, so vault data is never stored in the browser cache.
- The Electron window runs with `contextIsolation`, `sandbox`, no Node integration and no preload.
  It opens external links in your default browser.

## Packaging (optional)

The server runs straight from the repo, so packaging is not needed. `npm run package` builds an
AppImage of the **shell only** into `release/`. It still needs the server running from the repo
(or as the systemd service).

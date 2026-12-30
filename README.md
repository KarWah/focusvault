# FocusVault

[![CI](https://github.com/KarWah/ToDo/actions/workflows/ci.yml/badge.svg)](https://github.com/KarWah/ToDo/actions/workflows/ci.yml)
![Node 22.5+](https://img.shields.io/badge/node-22.5%2B-339933?logo=node.js&logoColor=white)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

A self-hosted todo list and calendar with an encrypted file vault behind it. It runs as one small
Node server on your own machine; you use it from a desktop window, any browser, or your phone,
where it installs as an app.

![FocusVault: the Today view on desktop](docs/screenshots/desktop-today.png)

## Screenshots

| Upcoming | Progress |
|---|---|
| ![Upcoming tasks grouped by day, with the month calendar beside them](docs/screenshots/desktop-upcoming.png) | ![Progress: level, weekly goal and a four-week activity heatmap](docs/screenshots/desktop-progress.png) |
| **Vault** | **In-app PDF reader** |
| ![The vault: encrypted photos, a video and documents in a grid](docs/screenshots/desktop-vault.jpg) | ![A PDF opened in the vault's built-in reader](docs/screenshots/desktop-pdf.png) |

<p align="center">
  <img src="docs/screenshots/phone-today.png" width="260" alt="Today view on a phone">
  &nbsp;&nbsp;&nbsp;
  <img src="docs/screenshots/phone-vault.jpg" width="260" alt="The vault on a phone">
</p>

<sub>Screenshots use generated demo data (`scripts/seed-demo.mjs`) and are taken by
`scripts/screenshots.mjs` in headless Chrome.</sub>

## Features

**Planner**
- Today, Upcoming, Calendar and All-tasks views; quick add; priorities, categories and due times
- Recurring tasks (daily, weekly on chosen days, monthly, yearly) and calendar notes, birthdays and deadlines
- A daily "top 3" focus list, one-click rescheduling of overdue tasks
- Progress: XP, levels, a weekly goal and a four-week activity heatmap
- Two-way Google Calendar sync (OAuth with PKCE)
- Reminders as Web Push notifications with *Done* and *Snooze* buttons, even when the app is closed

**Vault**
- Opened with Ctrl+Shift+L (or a long press on the logo on a phone), locked with a password
- Every file and thumbnail encrypted at rest with chunked AES-256-GCM; videos stream and seek without decrypting to disk
- Thumbnails for photos, GIFs, videos and audio cover art (ffmpeg)
- Built-in viewers for images, video, audio, text and PDF (pdf.js), on desktop and phone
- Private files behind an extra PIN; custom themes, backgrounds and stickers

**Everywhere**
- Installable PWA, reachable from your phone over Tailscale; Android Back closes dialogs as expected
- Optional Electron desktop window with a tray icon, which frees its memory when hidden

## How it works

```
┌──────────────┐  http://127.0.0.1:3000          ┌───────────────────────────────────┐
│ Desktop      │ ──────────────────────────────▶ │ server/   Node 22.5+, Express 5   │
│ (Electron)   │                                 │   /api    JSON API, Web Push      │
└──────────────┘                                 │   /       React UI from dist/     │
┌──────────────┐  https://<host>.<tailnet>.ts.net│   node:sqlite, ffmpeg             │
│ Phone / other│ ──────────────────────────────▶ │                                   │
│ PC (PWA)     │  (tailscale serve, tailnet only)│ ~/.config/focusvault              │
└──────────────┘                                 │   vault.sqlite, encrypted blobs   │
                                                 └───────────────────────────────────┘
```

| Layer | Technology |
|---|---|
| Server | Node.js 22.5+, Express 5, built-in `node:sqlite` (no native modules), web-push, ffmpeg |
| UI | React 18, webpack 5, pdf.js, a hand-written service worker (offline shell, push) |
| Desktop | Electron 45 (thin shell: sandboxed, no Node integration, no app logic) |
| Operations | systemd user service, Tailscale, pull-based auto-deploy; Docker + Caddy for hosting |
| Quality | ESLint, Node test runner, API smoke tests, headless-Chrome UI tests, GitHub Actions, Dependabot |

## Engineering highlights

- **Encryption design.** The vault password goes through scrypt and wraps a random data key, so
  changing the password re-encrypts nothing. Files are sealed in 256 KiB AES-GCM chunks with the
  header as authenticated data: any byte range can be decrypted on its own (video seeking), and
  truncated, reordered or swapped chunks are detected. → [docs/SECURITY.md](docs/SECURITY.md)
- **Web security.** Host allowlist against DNS rebinding, cross-site request blocking via
  `Sec-Fetch-Site`, a strict Content-Security-Policy with sandboxed API responses, rate-limited
  logins. The tests attack these on every run.
- **Continuous deployment without opening a port.** A systemd timer on the machine pulls new
  commits, builds and tests them in an isolated release folder, snapshots the database, switches
  atomically and rolls back automatically if the new version doesn't report healthy.
  → [docs/DEPLOY.md](docs/DEPLOY.md)
- **Small footprint.** The server uses about 100 MB of memory and runs under a systemd memory cap; ffmpeg runs as
  short-lived child processes; the desktop window is destroyed when hidden.
- **Tested in a real browser.** Headless-Chrome tests drive the phone UI (Back-button
  navigation, the PDF reader) and fail on any CSP violation; a fake Google Calendar server tests
  the two-way sync end to end.

## Getting started

Requirements: Linux, Node 22.5+ and ffmpeg.

```bash
npm install
npm run build        # build the UI into dist/
npm run server       # http://127.0.0.1:3000
```

**Try it with demo data**, in a scratch folder (never your real data):

```bash
FOCUSVAULT_DATA_DIR=/tmp/fv-demo PORT=3998 npm run server &
node scripts/seed-demo.mjs http://127.0.0.1:3998 /tmp/fv-demo   # vault password: demo password
```

Running it every day as a service, the desktop window, phone access over Tailscale,
notifications and backups are covered in [docs/SETUP.md](docs/SETUP.md).

**Development**

```bash
npm run dev:ui       # webpack dev server on :8080, API proxied to :3000
npm run lint
npm test             # unit tests, API smoke test, Google sync end-to-end test
npm run test:ui      # headless-Chrome UI tests (needs google-chrome-stable and a build)
```

## Documentation

| | |
|---|---|
| [docs/SETUP.md](docs/SETUP.md) | Install, run as a systemd service, desktop shell, Tailscale, notifications, backups |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Auto-deploy on your own PC; hosting on a VPS with Docker and Caddy |
| [docs/SECURITY.md](docs/SECURITY.md) | Threat model, request protections, encryption design, known limitations |
| [docs/API.md](docs/API.md) | HTTP API reference |
| [docs/GOOGLE_SETUP.md](docs/GOOGLE_SETUP.md) | Setting up Google Calendar sync |

## Project structure

```
server/            Express app, security middleware, SQLite access, encryption, sync, push
  routes/          one module per API area (todos, vault, theme, notifications, local files)
  google/          Google Calendar client, mapping and sync loop
src/               React UI
  components/Planner/   todo list, calendar, progress, settings
  components/Vault/     file browser, viewers, theming
electron/          desktop shell
deploy/            auto-deploy script and systemd units; Caddy config for hosting
scripts/           demo data and screenshots
test/              unit, smoke, Google sync and headless-Chrome tests
```

## Roadmap

- Encrypt vault metadata (file names, types, sizes) with the data key, with a migration
- Split the two largest UI components into hooks and smaller components
- Unit tests for the encryption layer (round trip, tampering, wrong key)

## License

[MIT](LICENSE)

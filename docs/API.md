# FocusVault API contract

The app is split into:

- **`server/`** — standalone Node (v26) service. Express 5 + built-in `node:sqlite`, no native modules.
  Listens on `127.0.0.1:3000` only (`PORT` env to override). Remote devices reach it via
  `tailscale serve` (HTTPS reverse proxy on the tailnet). Serves the built UI from `dist/` and the API under `/api`.
  Runs as a systemd user service. Data dir: `~/.config/focusvault` (`vault.sqlite`, `vault_blobs/`).
- **`src/`** — React UI, built by webpack into `dist/`. The *only* way the UI talks to the backend is
  `src/api.js` (fetch, same origin). There is no Electron IPC / preload / `window.api` anymore.
- **`electron/`** — thin desktop shell: a window pointing at `http://127.0.0.1:3000`, tray, single instance,
  SIGUSR1 toggles show/hide. It has no business logic and does not load sqlite/ffmpeg.

## Conventions

- JSON in/out. Errors: non-2xx with `{ "error": "message" }`.
- Vault auth is a session cookie `fv_session` (HttpOnly, SameSite=Strict) set by `POST /api/vault/unlock`.
  Vault endpoints return **401** when the session is missing/expired → UI shows the unlock prompt.
  Sessions expire after 12 h idle. `POST /api/vault/lock` ends the current session.
- Todo/calendar/notification endpoints need no password (only the owner's devices can reach the server).
- `src/api.js` throws `ApiError { status, message, retryAfter? }` on non-2xx.

## Types

```
Todo     { id:number, title, description:string|null, completed:boolean,
           priority:'low'|'medium'|'high'|'urgent', category:'work'|'personal'|'shopping'|'health'|'other',
           dueDate:'YYYY-MM-DD'|null, dueTime:'HH:MM'|null, createdAt:ISO, completedAt:ISO|null }
Event    { id:number, title, date:'YYYY-MM-DD', type:'note'|'birthday'|'deadline',
           notify:boolean, notifyTime:'HH:MM'|null, createdAt:ISO }
FileMeta { id:string, name, mimeType, size:number, createdAt:ISO, hidden:boolean, asset:boolean,
           hasThumb:boolean, thumbMime:'image/jpeg'|'image/gif'|null }
           asset=true: a theme-only file (sticker/background imported from the PC). Not shown in the
           normal file list; listed by GET /api/vault/assets. Any vault image/GIF/video can be used
           as a sticker or background whether or not it is an asset.
Sticker  { id, fileId:string|null, mimeType:string|null, imageData:dataURL|null (legacy, migrated to fileId on unlock),
           x, y, width, height, rotation (deg), opacity (0.1–1), zIndex }
           Render: image/* (incl. GIF) -> <img src=contentUrl(fileId)>; video/* -> <video src=contentUrl(fileId) autoplay muted loop playsinline>.
Theme    { colors:{primary,secondary,accent,background,surface,text},
           background: { fileId, mimeType, fit:'cover'|'contain'|'tile', position:string, dim:0–0.9, blur:0–20 } | null,
           backgroundImage: dataURL|null (legacy, read-only; migrated into `background` on unlock) }
           Theme media are served via contentUrl(fileId) even if the file is hidden (it is in use by the theme).
```

## Endpoints

### General
| Method | Path | Body / query | Response |
|---|---|---|---|
| GET | /api/client | – | `{ local:boolean }` — true when the request comes from this PC (not via tailscale). Enables the local file picker. |

### Todos & calendar (no vault auth)
| GET | /api/todos | – | `Todo[]` |
| POST | /api/todos | `{title, description?, priority?, category?, dueDate?, dueTime?}` | `Todo` |
| PATCH | /api/todos/:id | any subset of `{title, description, completed, priority, category, dueDate, dueTime}` | `Todo` |
| DELETE | /api/todos/:id | – | `{ok:true}` |
| GET | /api/events | – | `Event[]` |
| POST | /api/events | `{title, date, type?, notify?, notifyTime?}` | `Event` |
| PATCH | /api/events/:id | subset of the POST fields | `Event` |
| DELETE | /api/events/:id | – | `{ok:true}` |

### Notifications (no vault auth)
Reminders are sent by the server (Web Push to subscribed devices; optional Telegram as a fallback).
| GET | /api/notifications/settings | – | `{enabled, reminderMinutes, telegramBotToken, telegramChatId}` |
| PUT | /api/notifications/settings | subset of the above | same |
| GET | /api/push/key | – | `{publicKey}` (VAPID, base64url) |
| POST | /api/push/subscribe | `{subscription}` (PushSubscription JSON) | `{ok:true}` |
| POST | /api/push/unsubscribe | `{endpoint}` | `{ok:true}` |
| POST | /api/notifications/test | – | `{ok:true, sent:{push:n, telegram:boolean}}` |

### Vault auth
| GET | /api/vault/status | – | `{setup:boolean, unlocked:boolean, hiddenUnlocked:boolean, hasPin:boolean}` (setup=false → no password yet) |
| POST | /api/vault/setup | `{password}` (≥8 chars, only when not set up) | `{ok:true}` + session cookie |
| POST | /api/vault/unlock | `{password}` | `{ok:true}` + cookie; 401 wrong; 429 `{error, retryAfter}` |
| POST | /api/vault/lock | – | `{ok:true}` |
| POST | /api/vault/pin | `{pin}` 4 digits. Allowed if no PIN yet, or session is hiddenUnlocked | `{ok:true}` |
| POST | /api/vault/pin/verify | `{pin}` | `{ok:true}` (session becomes hiddenUnlocked) / 401 / 429 |
| POST | /api/vault/pin/lock | – | `{ok:true}` (session is no longer hiddenUnlocked) |

### Vault files (session required)
| GET | /api/vault/files | `?hidden=1` include hidden (requires hiddenUnlocked, else 403) | `{files:FileMeta[], hiddenCount:number}` newest first |
| GET | /api/vault/files/:id/content | Range supported; `?download=1` → attachment | decrypted bytes, correct Content-Type. Use directly as `<img src>`, `<video src>`, `<audio src>`, `<iframe src>`, `fetch().text()` |
| GET | /api/vault/files/:id/thumb | – | image bytes (jpeg or animated gif), 404 if none |
| POST | /api/vault/files | multipart/form-data, field `files` (repeatable); `?asset=1` imports as theme assets | `{files:FileMeta[], errors:[{name,error}]}` |
| POST | /api/vault/import-local | `{paths:string[], asset?:boolean}` (local clients only) | `{files:FileMeta[], errors:[{path,error}]}` |
| GET | /api/vault/assets | – | `{files:FileMeta[]}` theme assets, newest first |
| PATCH | /api/vault/files/:id | `{name?, hidden?, asset?}` (un-hiding requires hiddenUnlocked; asset:false moves it into the normal vault) | `FileMeta` |
| DELETE | /api/vault/files/:id | – | `{ok:true}` (also removes stickers using it and clears it as background) |
| POST | /api/vault/files/bulk | `{ids:string[], action:'delete'|'hide'|'unhide'}` | `{ok:true, count}` |

### Vault theme (session required)
| GET | /api/vault/theme | – | `{theme:Theme, stickers:Sticker[]}` |
| PUT | /api/vault/theme | `{colors, background}` (background.fileId must be an image/GIF/video in the vault, or background null) | `{ok:true}` |
| POST | /api/vault/stickers | `{fileId, x?, y?, width?, height?, rotation?, opacity?, zIndex?}` (image/GIF/video file) | `Sticker` |
| PATCH | /api/vault/stickers/:id | subset of `{x,y,width,height,rotation,opacity,zIndex}` | `{ok:true}` |
| DELETE | /api/vault/stickers/:id | – | `{ok:true}` |
| DELETE | /api/vault/stickers | – | `{ok:true}` |

### Local file picker (local clients only, session required; 403 otherwise)
| GET | /api/local/places | – | `{home, pictures, videos, downloads, documents}` (null if missing) |
| GET | /api/local/dir | `?path=` | `{path, parent, items:[{name, path, isDirectory, size, mimeType, modifiedAt}]}` |
| GET | /api/local/thumb | `?path=` | image bytes (jpeg/gif), 404 if not possible |

## Vault entry ("disguise")
The app opens on the todo dashboard. The vault is reached by **Ctrl+Shift+L** (desktop) or a
**long-press (~700 ms) on the "FocusVault" brand title** (touch/phone). Both open the unlock prompt
(or the setup prompt if `status.setup === false`). Ctrl+Shift+L inside the vault locks it.

## Additions (in progress — see sections below; owners noted)

### Recurrence (shared schema)
```
Recurrence { freq:'daily'|'weekly'|'monthly'|'yearly', interval:int>=1,
             weekdays?: int[] (0=Sun..6, weekly only), until?: 'YYYY-MM-DD' } | null
Todo.recurrence, Event.recurrence  (events: e.g. yearly birthdays; expanded for display client-side)
```
Completing a recurring todo (`PATCH {completed:true}`) records the completion (XP, history) and
**rolls the task forward**: `dueDate` moves to the next occurrence and `completed` stays false.
The response is the updated Todo plus `rolledOver:true` and `completedOccurrence:'YYYY-MM-DD'`.
If the next occurrence would be after `until`, the task is completed normally.

### Google Calendar (owner: google agent) — `server/google/`, routes under `/api/google/*`
Read-only Google events shown in FocusVault:
```
GoogleEvent { id, title, start: ISO datetime | 'YYYY-MM-DD', end, allDay:boolean, htmlLink, calendarName, color? }
GET /api/google/events?from=YYYY-MM-DD&to=YYYY-MM-DD  -> { connected:boolean, events: GoogleEvent[] }
```
UI: `src/components/SFWMode/GoogleCalendarSettings.jsx` (default export, no props) is rendered by
the todo Settings page under "Integrations"; `src/components/SFWMode/useGoogleEvents.js`
(`export default function useGoogleEvents(fromDate, toDate) -> GoogleEvent[]`, [] when not
connected) is used by the calendar/day views.

### App login / public mode (owner: lead)
When `FOCUSVAULT_PUBLIC=1` (hosted on the internet) every `/api` route except `/api/auth/*`,
`/api/health` requires an app session (cookie `fv_app`, 30 days). Locally/Tailscale it is off.
```
GET  /api/auth/status -> { required:boolean, loggedIn:boolean, setup:boolean }
POST /api/auth/setup  { username, password }   (first run in public mode)
POST /api/auth/login  { username, password }
POST /api/auth/logout
```
Any 401 with `{ error, code:'app_login' }` means "show the app login screen" (App.jsx handles it).
The vault password stays separate.

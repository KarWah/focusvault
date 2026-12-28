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
           dueDate:'YYYY-MM-DD'|null, dueTime:'HH:MM'|null, createdAt:ISO, completedAt:ISO|null,
           recurrence:Recurrence|null, recurAnchor:'YYYY-MM-DD'|null (server-managed series start),
           dueSetAt:ISO|null (server-managed: when the due date was last set) }
Event    { id:number, title, date:'YYYY-MM-DD', type:'note'|'birthday'|'deadline',
           notify:boolean, notifyTime:'HH:MM'|null, recurrence:Recurrence|null, createdAt:ISO }
           (a recurring event's `date` is the first occurrence; see "Recurrence" below)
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
| POST | /api/todos | `{title, description?, priority?, category?, dueDate?, dueTime?, recurrence?}` | `Todo` (+`xpGained` if scheduling XP was awarded) |
| PATCH | /api/todos/:id | any subset of `{title, description, completed, priority, category, dueDate, dueTime, recurrence}` | `Todo` + completion extras (see "Completing tasks") |
| DELETE | /api/todos/:id | – | `{ok:true}` |
| POST | /api/todos/:id/complete | `{}` | same as `PATCH {completed:true}` (used by notification "Done") |
| POST | /api/todos/:id/undo-complete | `{}` | `Todo + {undone, xpRemoved}` |
| POST | /api/todos/:id/snooze | `{minutes?}` (5–10080, default 60) | `Todo` — due date/time set to now + minutes (timezone setting); 409 if done |
| POST | /api/todos/reschedule-overdue | `{to:'tomorrow'\|'today'}` | `{count, todos:Todo[]}` — `tomorrow` moves every unfinished task due today or earlier; `today` moves overdue ones |
| GET | /api/progress | – | `Progress` (see "Progression") |
| PUT | /api/progress/settings | subset of `{enabled, weeklyGoal (1–500), celebrate, timezone}` | `Progress` |
| PUT | /api/progress/top3 | `{ids:number[]}` (≤ 3 task ids) | `Progress.today` |
| GET | /api/events | – | `Event[]` |
| POST | /api/events | `{title, date, type?, notify?, notifyTime?, recurrence?}` | `Event` |
| PATCH | /api/events/:id | subset of the POST fields | `Event` |
| DELETE | /api/events/:id | – | `{ok:true}` |

### Notifications (no vault auth)
Reminders are sent by the server (Web Push to subscribed devices; optional Telegram as a fallback).
| GET | /api/notifications/settings | – | `NotificationSettings` (see "Nudges") |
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
| POST | /api/vault/password | `{current, next}` (session required; next ≥ 8 chars) | `{ok:true}` — re-wraps the data key, signs out other sessions; 401 wrong current, 429 throttled |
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

### Recurring tasks, progression & nudges (owner: todo agent)
Code: `server/recurrence.js` (pure; also imported by the UI), `server/progress.js`, `server/notify.js`,
routes in `server/routes/todos.js` / `notifications.js`. Tables: `todo_completions`, `xp_events`.

**Recurrence semantics.** Occurrences are counted from the series anchor (`recurAnchor`, = the due date
when the recurrence or due date was last set by the user): daily = anchor + k·interval days; weekly = the
given weekdays (default: anchor's weekday) in every interval-th week (Sunday-first weeks); monthly = the
anchor's day of month, clamped (Jan 31 → Feb 28/29 → Mar 31, no drift); yearly = same month/day
(Feb 29 → Feb 28). `until` is inclusive. A recurring task always has a due date (if none is given, the
first occurrence on/after today). When rolling forward, the next occurrence is the first one after the
completed occurrence **and not before today** (missed occurrences are skipped). Snoozing / rescheduling
moves the current occurrence without changing the anchor.

**Completing tasks.** `PATCH {completed:true}` / `POST …/complete` respond with the Todo plus
`{ xpGained, xpBreakdown:[{label, xp}], levelUp:{level, title}|null, rolledOver, completedOccurrence }`.
**Undo:** `POST …/undo-complete`, or `PATCH {completed:false}`. If the latest completion is ≤ 10 minutes
old it is reversed (completion row + its XP removed; a rolled task gets its previous due date/time back);
`{undone:true, xpRemoved}`. Later, un-checking just marks the task open again and keeps the XP
(`undone:false`). The UI's toast "Undo" uses `undo-complete`.

**XP rules** (completion XP is only earned once per one-off task, once per day per recurring task):
| | XP |
|---|---|
| Done — by priority low / medium / high / urgent | 5 / 10 / 15 / 20 |
| Planned ahead — the due date was set ≥ 1 h before completing | +5 |
| On time — completed on/before the due time (end of day if no time) | +5 |
| One of today's top 3 | +10 each |
| All 3 of today's top 3 done | +25 |
| Scheduling — giving a task a date **and** time (once per task, max 10 XP/day) | +2 |
Completion XP is capped at 250 per day. XP is never removed for missed or overdue tasks.
Levels: reaching level n needs 100·(n−1)^1.5 total XP (L2 100, L3 283, L5 800, L10 2700, L20 8282);
20 titles from "Getting started" to "Legend". The weekly goal (default 15 tasks, Mon–Sun) replaces streaks.
```
Progress { xp, level, levelTitle, xpIntoLevel, xpForNextLevel,
           weekly:{ goal, done, daysActive, weekStart:'YYYY-MM-DD' (Monday) },
           today:{ date, done, top3:number[], top3Done, top3DoneIds:number[] },
           history:[{date, done, xp}] (28 days, oldest first), recent:[{title, xp, at}] (8),
           levels:[{level, title, xp}], settings:{ enabled, weeklyGoal, celebrate, timezone } }
```
With `settings.enabled:false` the UI hides all progression; the server keeps recording completions.

**Nudges.** Server-side, evaluated every minute in the `timezone` setting (IANA name; the UI sends the
browser's zone when saving notification settings; default: the server's zone).
```
NotificationSettings { enabled, reminderEnabled, reminderMinutes, atDue,
  morningEnabled (true), morningTime ('08:30'), eveningEnabled (false), eveningTime ('20:30'),
  quietEnabled (true), quietStart ('22:00'), quietEnd ('07:30'), timezone, telegramBotToken, telegramChatId }
```
- Morning plan: "N tasks today (M overdue)" + "pick your top 3" → `/?view=today&top3=1`. Overdue tasks
  are only mentioned here (no separate pushes). Sent within 3 h of its time.
- At due time (tasks with a time): push with actions `done` / `snooze`, `todoId` → service worker calls
  `POST /api/todos/:id/complete` or `/snooze {minutes:60}` and shows a short confirmation. More than two
  due at once are folded into one summary. Plain tap opens `/?view=today&task=<id>`.
- "Reminder X minutes before" stays optional (`reminderEnabled`).
- Evening review (off by default): "You finished N today. M left — move them to tomorrow?" →
  `/?view=today&review=1` (the Today view offers "Move to tomorrow" → `reschedule-overdue`).
- Quiet hours: nothing is sent; due-time pushes and notes are deferred to the end of quiet hours, a
  morning/evening time inside quiet hours moves to its end. De-duplicated via `notifications_sent`.
- Push payload: `{ title, body, tag, url, actions?:[{action, title}], todoId? }`.

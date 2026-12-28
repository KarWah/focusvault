# Connecting FocusVault to Google Calendar

FocusVault syncs **both ways** with Google Calendar: your tasks that have a due date and your calendar notes and birthdays
show up in a dedicated **"FocusVault"** Google calendar. Anything you change there (title, date, time, description)
comes back to FocusVault, and events you add to that calendar become new FocusVault tasks.
Your other Google calendars can also be shown, read-only, in FocusVault's calendar and day views.

FocusVault talks to Google with **your own** OAuth client, so no third party ever sees your data. Setting it up takes
about 10 minutes, and you only do it once.

---

## 1. Create a Google Cloud project

1. Open <https://console.cloud.google.com/> and sign in with the Google account whose calendar you want to use.
2. Click the project picker at the top (next to "Google Cloud"), then **New project**.
3. Name it e.g. `FocusVault`, leave Organization as is, and click **Create**. Make sure the new project is selected in the picker.

## 2. Enable the Google Calendar API

1. Go to **APIs & Services → Library** (or open <https://console.cloud.google.com/apis/library/calendar-json.googleapis.com>).
2. Search for **Google Calendar API**, open it, and click **Enable**.

## 3. Configure the OAuth consent screen

1. Go to **APIs & Services → OAuth consent screen**. In the newer console this is called **Google Auth Platform**; click **Get started** if asked.
2. **App information**: App name `FocusVault`, user support email = your email. Click **Next**.
3. **Audience**: choose **External**. Click **Next**.
4. **Contact information**: your email. Click **Next**, accept the policy, then **Create**.
5. **Data access** (or "Scopes"): you can skip this. FocusVault asks for its scopes when you connect.
6. **Audience → Test users**: click **Add users**, enter **your own Google address**, and **Save**.
   While the app is in *Testing*, only test users can connect.

> **The 7-day limit:** while an *External* app is in **Testing**, Google expires its refresh tokens after **7 days**.
> FocusVault then shows "Google access expired" and you have to click **Reconnect**.
> To avoid this, go to **Audience** and click **Publish app** (status "In production").
> For a personal app you don't need Google's verification. When you connect, Google shows an
> "unverified app" warning instead; click **Advanced → Go to FocusVault (unsafe)**. It is your own app.
> (Unverified apps are limited to 100 users, which doesn't matter here.)

## 4. Create the OAuth client

1. Go to **APIs & Services → Credentials** (or **Google Auth Platform → Clients**), then **Create credentials → OAuth client ID**.
2. **Application type: Web application**. Name: `FocusVault`.
3. Leave **Authorized JavaScript origins** empty.
4. Under **Authorized redirect URIs**, click **Add URI** for **every address you open FocusVault from**.
   Settings → Integrations → Google Calendar shows the exact one for the address you're using, with a copy button:
   - on this PC: `http://localhost:3000/api/google/callback` (and/or `http://127.0.0.1:3000/api/google/callback`)
   - via Tailscale: `https://<your-machine>.<tailnet>.ts.net/api/google/callback`
   - hosted: `https://<your-domain>/api/google/callback`

   Google only allows `http://` for localhost. Every other address must be `https://`.
   The URI must match **exactly** (scheme, host, port, no trailing slash).
5. Click **Create**. A dialog shows the **Client ID** (`…apps.googleusercontent.com`) and **Client secret** (`GOCSPX-…`).
   Copy both. You can view them again later under Credentials.

## 5. Connect in FocusVault

1. In FocusVault open **Settings → Integrations → Google Calendar**.
2. Paste the **Client ID** and **Client secret**, then click **Save client**.
   *(Alternative for servers: set the `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` environment variables. The fields are then hidden.)*
3. Click **Connect Google account**. A Google window opens (a full-page redirect on phones). Choose your account,
   **tick every permission checkbox**, and allow. You come back to FocusVault with "Connected as …".
4. FocusVault creates a calendar called **FocusVault** in your Google account and pushes your dated tasks and notes into it.
   Under **Show in FocusVault**, tick the calendars (e.g. your primary or a family calendar) you want to see inside FocusVault.

That's it. FocusVault checks Google every 3 minutes, pushes your own changes within a couple of seconds,
and you can always press **Sync now**.

---

## What gets synced, and how

| FocusVault | Google |
|---|---|
| Task with a due date (no time) | All-day event |
| Task with a due date + time | 30-minute event at that time (in FocusVault's time zone) |
| Repeating task | Repeating event (RRULE). When you complete it, FocusVault moves the series to the next occurrence |
| Completed task | Stays in Google, shown as `✓ Title`, grey, and "free" (not deleted, so your history stays visible) |
| Task without a due date | Not synced |
| Note / deadline / birthday | All-day event (colour by type). Repeating if it has a recurrence (e.g. yearly birthdays) |

Changes made in **Google** (in the FocusVault calendar):

- Edit title, date/time, description or repeat rule → updates the FocusVault item.
- Add `✓ ` in front of a one-off task's title → marks it completed.
- **Delete** a task's event → the task is **kept** but unscheduled (its due date is cleared). Nothing is lost by accident.
  Deleting a note's event deletes the note, because notes can't exist without a date.
- **Create** an event → becomes a new FocusVault task.
- Editing a single occurrence of a repeating event is not mirrored. Edit the whole series instead.
- If the same item was changed on both sides between two syncs, the **most recent change wins**.

Your other calendars are only **read**: they're never changed and never stored in FocusVault's database.

## Permissions

By default FocusVault asks for the narrowest scopes that work:

- `calendar.app.created`: create the FocusVault calendar and manage events **only in calendars FocusVault created**
- `calendar.calendarlist.readonly`: list your calendars (to show them and get your email address)
- `calendar.events.readonly`: read events of the calendars you choose to show

If you'd rather FocusVault write into one of your existing calendars, turn on **Advanced → Allow writing to my existing
calendars** and reconnect. That requests the full `calendar` scope and lets you pick the calendar under **Write to**.
(New events you add to a calendar FocusVault didn't create are *not* imported as tasks, so your normal appointments
don't turn into todos.)

## Security

- The refresh token and client secret are stored **encrypted** (AES-256-GCM) in FocusVault's database. The key is
  derived from `<data dir>/server-secret`, a random file created with `0600` permissions on first use. Keep that file
  with your backups. Without it you'll just need to reconnect.
- The sign-in uses PKCE and a single-use `state` that expires after 10 minutes.
- **Disconnect** revokes FocusVault's access at Google and deletes the tokens. You can also revoke it at
  <https://myaccount.google.com/connections>.

## Troubleshooting

| Problem | Fix |
|---|---|
| `Error 400: redirect_uri_mismatch` | Add the exact redirect URI shown in FocusVault to the OAuth client (step 4). Changes can take a few minutes to apply. |
| `Error 403: access_denied` / "app has not completed verification" | Add your account as a **test user** (step 3.6) or publish the app. |
| "Google access expired" after a week | The app is in Testing (7-day tokens). Reconnect, or publish the app (see step 3). |
| "Some permissions weren't granted" | Reconnect and tick all checkboxes on Google's consent screen. |
| "Google did not return a refresh token" | Remove FocusVault at myaccount.google.com → Security → Third-party connections, then connect again. |
| Opening FocusVault over plain `http://<ip>` | Google won't accept that redirect. Use `http://localhost:3000` on the PC, or the https Tailscale/hosted address. |
| Deleted the FocusVault calendar in Google | FocusVault creates a new one on the next sync and pushes everything again. |

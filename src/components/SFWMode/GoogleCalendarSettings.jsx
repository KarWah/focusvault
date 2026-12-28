import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CalendarSync, RefreshCw, Copy, Check, KeyRound, ListChecks, StickyNote, CalendarCheck,
  ChevronRight, CircleAlert, ShieldCheck, Unplug, Info, ExternalLink, PenLine,
} from 'lucide-react';
import { api } from '../../api';
import Switch from './Switch';
import './GoogleCalendarSettings.css';

const ic = { size: 18, strokeWidth: 1.75, 'aria-hidden': true };
const changed = () => window.dispatchEvent(new Event('focusvault:google-changed'));

function ago(iso) {
  if (!iso) return 'never';
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

const Msg = ({ m }) =>
  m ? (
    <p className={`fv-ns-msg ${m.ok ? 'ok' : 'err'}`} role={m.ok ? 'status' : 'alert'}>
      {m.text}
    </p>
  ) : null;

function CopyField({ value }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = value;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="fv-gc-copy">
      <code>{value}</code>
      <button type="button" className="fv-icon-btn sm" onClick={copy} aria-label={copied ? 'Copied' : 'Copy redirect URI'} title="Copy">
        {copied ? <Check size={15} strokeWidth={2} aria-hidden="true" /> : <Copy size={15} strokeWidth={1.75} aria-hidden="true" />}
      </button>
    </div>
  );
}

/** Steps + client ID/secret form. */
function CredentialsForm({ status, onSaved, compact = false }) {
  const [clientId, setClientId] = useState(status.credentialsSource === 'settings' ? status.clientId || '' : '');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const env = status.credentialsSource === 'env';

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const body = { clientId: clientId.trim() };
      if (secret.trim()) body.clientSecret = secret.trim();
      const s = await api.google.saveConfig(body);
      setSecret('');
      setMsg({ ok: true, text: 'Saved. Now connect your Google account.' });
      onSaved(s);
    } catch (err) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const others = status.redirectUris.filter((u) => u !== status.redirectUri);
  return (
    <div className="fv-gc-body">
      {compact && <span className="fv-label">Redirect URI (add it to your OAuth client)</span>}
      {!compact && <ol className="fv-gc-steps">
        <li>
          In{' '}
          <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">
            Google Cloud Console <ExternalLink size={12} aria-hidden="true" />
          </a>{' '}
          create a project and enable the <strong>Google Calendar API</strong>.
        </li>
        <li>Set up the OAuth consent screen (External) and add your Google account as a test user.</li>
        <li>
          Create an OAuth client ID of type <strong>Web application</strong> and add this redirect URI:
        </li>
      </ol>}
      <CopyField value={status.redirectUri} />
      {!status.secureOrigin && (
        <p className="fv-gc-warn">
          <CircleAlert size={14} aria-hidden="true" /> Google only accepts <code>http://</code> for localhost. Open
          FocusVault via <code>http://localhost</code> on this PC or its https:// (Tailscale or hosted) address to connect.
        </p>
      )}
      {others.length > 0 && (
        <details className="fv-gc-more">
          <summary>Other addresses you use FocusVault from</summary>
          <p className="fv-group-sub">Add each one you want to connect from (you can add several to the same client).</p>
          {others.map((u) => <CopyField key={u} value={u} />)}
        </details>
      )}
      {!compact && (
        <ol className="fv-gc-steps" start={4}>
          <li>Paste the client ID and secret below. Full guide: <code>docs/GOOGLE_SETUP.md</code>.</li>
        </ol>
      )}
      {env ? (
        <p className="fv-group-sub">The client is set by the server (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).</p>
      ) : (
        <form className="fv-gc-form" onSubmit={save}>
          <label className="fv-field">
            <span className="fv-label">Client ID</span>
            <input
              className="fv-input"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              placeholder="1234-abc.apps.googleusercontent.com"
              autoComplete="off"
              spellCheck={false}
              required
            />
          </label>
          <label className="fv-field">
            <span className="fv-label">Client secret</span>
            <input
              type="password"
              className="fv-input"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder={status.hasClientSecret ? 'Saved (leave empty to keep)' : 'GOCSPX-…'}
              autoComplete="off"
              spellCheck={false}
              required={!status.hasClientSecret}
            />
          </label>
          <div className="fv-gc-actions">
            <button type="submit" className="fv-btn fv-btn-subtle" disabled={busy || !clientId.trim()}>
              {busy ? 'Saving…' : 'Save client'}
            </button>
          </div>
          <Msg m={msg} />
        </form>
      )}
    </div>
  );
}

/** Settings → Integrations → Google Calendar. Self-contained (no props). */
const GoogleCalendarSettings = () => {
  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [cals, setCals] = useState(null);
  const [busy, setBusy] = useState(''); // 'connect' | 'sync' | 'disconnect' | 'settings'
  const [msg, setMsg] = useState(null);
  const popupRef = useRef(null);

  const refresh = useCallback(async () => {
    try {
      const s = await api.google.status();
      setStatus(s);
      setLoadError('');
      return s;
    } catch (err) {
      setLoadError(err.message);
      return null;
    }
  }, []);

  const loadCalendars = useCallback(async (force) => {
    try {
      const r = await api.google.calendars(force);
      setCals(r.calendars);
    } catch (err) {
      setCals([]);
      setMsg({ ok: false, text: `Couldn't load your calendars: ${err.message}` });
    }
  }, []);

  useEffect(() => {
    refresh();
    // Back from a same-window redirect (phones): /?google=connected|error
    const params = new URLSearchParams(window.location.search);
    const g = params.get('google');
    if (g) {
      setMsg(g === 'connected' ? { ok: true, text: 'Google Calendar connected.' } : { ok: false, text: 'Google sign-in did not complete.' });
      params.delete('google');
      const q = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (q ? `?${q}` : '') + window.location.hash);
      changed();
    }
    const onMessage = (e) => {
      if (e.origin !== window.location.origin || e.data?.type !== 'focusvault-google') return;
      setBusy('');
      setMsg({ ok: !!e.data.ok, text: e.data.message });
      refresh();
      changed();
    };
    const onFocus = () => refresh();
    window.addEventListener('message', onMessage);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  const connected = !!status?.connected;
  useEffect(() => {
    if (connected) loadCalendars(false);
    else setCals(null);
  }, [connected, loadCalendars]);

  // While a sync runs in the background (right after connecting), poll briefly.
  useEffect(() => {
    if (!status?.syncing) return undefined;
    const t = setTimeout(refresh, 1500);
    return () => clearTimeout(t);
  }, [status, refresh]);

  const connect = async () => {
    setBusy('connect');
    setMsg(null);
    try {
      const { url } = await api.google.connect();
      const small = window.matchMedia('(max-width: 760px), (display-mode: standalone)').matches;
      const w = small ? null : window.open(url, 'fv-google-oauth', 'popup,width=520,height=700');
      if (w) {
        popupRef.current = w;
        const timer = setInterval(() => {
          if (w.closed) {
            clearInterval(timer);
            setBusy((b) => (b === 'connect' ? '' : b));
            refresh().then(() => changed());
          }
        }, 700);
      } else {
        window.location.assign(url);
      }
    } catch (err) {
      setBusy('');
      setMsg({ ok: false, text: err.message });
    }
  };

  const syncNow = async () => {
    setBusy('sync');
    setMsg(null);
    try {
      const s = await api.google.sync();
      setStatus(s);
      if (s.result?.error) setMsg({ ok: false, text: s.result.error });
      else {
        const p = s.result?.pulled || {};
        const q = s.result?.pushed || {};
        const n = (p.updated || 0) + (p.created || 0) + (p.removed || 0) + (q.inserted || 0) + (q.patched || 0) + (q.deleted || 0);
        setMsg({ ok: true, text: n ? `Synced ${n} change${n === 1 ? '' : 's'}.` : 'Everything is up to date.' });
      }
      changed();
      loadCalendars(true);
    } catch (err) {
      setMsg({ ok: false, text: err.message });
      refresh();
    } finally {
      setBusy('');
    }
  };

  const disconnect = async () => {
    if (!window.confirm('Disconnect Google Calendar? Events already in Google stay there.')) return;
    setBusy('disconnect');
    try {
      setStatus(await api.google.disconnect());
      setMsg({ ok: true, text: 'Disconnected.' });
      changed();
    } catch (err) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy('');
    }
  };

  const save = async (patch, { reloadCals = false } = {}) => {
    setBusy('settings');
    setMsg(null);
    try {
      setStatus(await api.google.saveSettings(patch));
      if (reloadCals) await loadCalendars(true);
      if ('visibleCalendars' in patch) changed();
    } catch (err) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy('');
    }
  };

  if (loadError) return <p className="fv-ns-msg err">Couldn&apos;t load Google Calendar settings: {loadError}</p>;
  if (!status) return <div className="fv-skel-row" />;

  const needsReconnect = status.needsReconnect;
  const pill = !status.configured
    ? ['Not set up', '']
    : !connected ? ['Not connected', ''] : needsReconnect ? ['Reconnect', 'warn'] : status.lastError ? ['Error', 'warn'] : ['Connected', 'ok'];
  const visibleSet = new Set(
    status.visibleCalendars || (cals || []).filter((c) => c.primary).map((c) => c.id),
  );
  const showable = (cals || []).filter((c) => !c.isFocusVault);
  const writable = (cals || []).filter((c) => c.writable);
  const toggleVisible = (id, on) => {
    const next = new Set(visibleSet);
    if (on) next.add(id); else next.delete(id);
    save({ visibleCalendars: [...next] });
  };

  return (
    <section className="fv-gc" aria-label="Google Calendar">
      <div className="fv-group">
        <div className="fv-group-row">
          <span className="fv-group-icon fv-gc-brand"><CalendarSync {...ic} /></span>
          <span className="fv-group-text">
            <span className="fv-group-label">Google Calendar</span>
            <span className="fv-group-sub">
              {connected
                ? `${status.email || 'Google account'} · synced ${ago(status.lastSync)}`
                : 'Two-way sync for tasks and notes'}
            </span>
          </span>
          <span className={`fv-gc-pill ${pill[1]}`}>{pill[0]}</span>
        </div>

        {(needsReconnect || (connected && status.lastError)) && (
          <div className="fv-group-row note fv-gc-alert">
            <span className="fv-group-icon"><CircleAlert {...ic} /></span>
            <span className="fv-group-text">
              <span className="fv-group-label">{needsReconnect ? 'Google access expired' : 'Last sync failed'}</span>
              <span className="fv-group-sub">
                {needsReconnect
                  ? 'Google stopped accepting FocusVault\u2019s access (revoked, or the 7-day limit of apps in testing). Connect again to resume.'
                  : status.lastError.message}
              </span>
            </span>
          </div>
        )}

        {connected && status.missingScopes?.length > 0 && !needsReconnect && (
          <div className="fv-group-row note fv-gc-alert">
            <span className="fv-group-icon"><CircleAlert {...ic} /></span>
            <span className="fv-group-sub">
              Some permissions weren&apos;t granted on Google&apos;s consent screen. Reconnect and tick all boxes so sync works.
            </span>
          </div>
        )}

        {status.configured && (!connected || needsReconnect || status.missingScopes?.length > 0) && (
          <button type="button" className="fv-group-row action" onClick={connect} disabled={busy === 'connect'}>
            <span className="fv-group-icon"><ShieldCheck {...ic} /></span>
            <span className="fv-group-text">
              <span className="fv-group-label accent">
                {busy === 'connect' ? 'Waiting for Google…' : connected ? 'Reconnect Google account' : 'Connect Google account'}
              </span>
              <span className="fv-group-sub">You&apos;ll sign in on Google&apos;s page and come back here</span>
            </span>
            <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" className="fv-gc-caret" />
          </button>
        )}

        {connected && !needsReconnect && (
          <button type="button" className="fv-group-row action" onClick={syncNow} disabled={busy === 'sync' || status.syncing}>
            <span className="fv-group-icon">
              <RefreshCw {...ic} className={busy === 'sync' || status.syncing ? 'fv-gc-spin' : ''} />
            </span>
            <span className="fv-group-text">
              <span className="fv-group-label accent">{busy === 'sync' || status.syncing ? 'Syncing…' : 'Sync now'}</span>
              <span className="fv-group-sub">
                {status.linkedCount} item{status.linkedCount === 1 ? '' : 's'} linked · checks Google every {status.pollMinutes} min
              </span>
            </span>
          </button>
        )}
      </div>
      <Msg m={msg} />

      {!status.configured && (
        <>
          <h3 className="fv-group-title">Set up</h3>
          <div className="fv-group">
            <CredentialsForm status={status} onSaved={setStatus} />
          </div>
        </>
      )}

      {connected && !needsReconnect && (
        <>
          <h3 className="fv-group-title">Sync to Google</h3>
          <div className="fv-group">
            <div className="fv-group-row">
              <span className="fv-group-icon"><ListChecks {...ic} /></span>
              <span className="fv-group-text">
                <span className="fv-group-label">Tasks</span>
                <span className="fv-group-sub">Tasks with a due date, including repeating ones</span>
              </span>
              <Switch checked={status.syncTasks} onChange={(v) => save({ syncTasks: v })} disabled={busy === 'settings'} label="Sync tasks" />
            </div>
            <div className="fv-group-row">
              <span className="fv-group-icon"><StickyNote {...ic} /></span>
              <span className="fv-group-text">
                <span className="fv-group-label">Notes &amp; birthdays</span>
                <span className="fv-group-sub">Calendar notes, deadlines and birthdays as all-day events</span>
              </span>
              <Switch checked={status.syncNotes} onChange={(v) => save({ syncNotes: v })} disabled={busy === 'settings'} label="Sync notes" />
            </div>
            <label className="fv-group-row fv-gc-write">
              <span className="fv-group-icon"><CalendarCheck {...ic} /></span>
              <span className="fv-group-text">
                <span className="fv-group-label">Write to</span>
                <span className="fv-group-sub">
                  {status.calendar?.owned ? 'Events you add to this calendar become tasks' : 'FocusVault items go to this calendar'}
                </span>
              </span>
              <span className="fv-group-select">
                <select
                  value={status.calendar?.id || ''}
                  disabled={busy === 'settings'}
                  onChange={(e) => {
                    if (window.confirm('Move FocusVault\u2019s events to this calendar? They are removed from the current one.')) {
                      save({ calendarId: e.target.value }, { reloadCals: true });
                    }
                  }}
                >
                  {!status.calendar && <option value="">FocusVault (creating…)</option>}
                  {status.calendar && !writable.some((c) => c.id === status.calendar.id) && (
                    <option value={status.calendar.id}>{status.calendar.summary}</option>
                  )}
                  {writable.map((c) => (
                    <option key={c.id} value={c.id}>{c.summary}</option>
                  ))}
                  <option value="new">New “FocusVault” calendar</option>
                </select>
                <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
              </span>
            </label>
          </div>

          <h3 className="fv-group-title">Show in FocusVault</h3>
          <div className="fv-group">
            {cals === null && <div className="fv-group-row"><span className="fv-group-sub">Loading calendars…</span></div>}
            {cals && showable.length === 0 && (
              <div className="fv-group-row"><span className="fv-group-sub">No other calendars found.</span></div>
            )}
            {showable.map((c) => (
              <label key={c.id} className="fv-group-row fv-gc-cal">
                <span className="fv-gc-dot" style={{ background: c.color || 'var(--text-3)' }} aria-hidden="true" />
                <span className="fv-group-text">
                  <span className="fv-group-label">{c.summary}</span>
                  {c.primary && <span className="fv-group-sub">Primary</span>}
                </span>
                <input
                  type="checkbox"
                  className="fv-gc-check"
                  checked={visibleSet.has(c.id)}
                  disabled={busy === 'settings'}
                  onChange={(e) => toggleVisible(c.id, e.target.checked)}
                />
              </label>
            ))}
          </div>
          <p className="fv-gc-foot">
            <Info size={13} aria-hidden="true" /> Read-only: these show up in your calendar and day views but are never changed.
          </p>
        </>
      )}

      {status.configured && (
        <details className="fv-group fv-ns-details fv-gc-advanced">
          <summary className="fv-group-row">
            <span className="fv-group-icon"><KeyRound {...ic} /></span>
            <span className="fv-group-text">
              <span className="fv-group-label">Advanced</span>
              <span className="fv-group-sub">OAuth client, permissions, disconnect</span>
            </span>
            <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" className="fv-details-caret" />
          </summary>
          <div className="fv-group-row">
            <span className="fv-group-icon"><PenLine {...ic} /></span>
            <span className="fv-group-text">
              <span className="fv-group-label">Allow writing to my existing calendars</span>
              <span className="fv-group-sub">
                Asks Google for full calendar access instead of only the FocusVault calendar. Applies when you
                (re)connect.{status.accessMode === 'full' && connected && !status.fullAccessGranted ? ' Reconnect to apply.' : ''}
              </span>
            </span>
            <Switch
              checked={status.accessMode === 'full'}
              onChange={(v) => save({ accessMode: v ? 'full' : 'minimal' })}
              disabled={busy === 'settings'}
              label="Full calendar access"
            />
          </div>
          <CredentialsForm status={status} onSaved={setStatus} compact />
          {connected && (
            <button type="button" className="fv-group-row action" onClick={disconnect} disabled={busy === 'disconnect'}>
              <span className="fv-group-icon danger"><Unplug {...ic} /></span>
              <span className="fv-group-text">
                <span className="fv-group-label danger">{busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect Google'}</span>
                <span className="fv-group-sub">Revokes FocusVault&apos;s access. Events already in Google stay there.</span>
              </span>
            </button>
          )}
        </details>
      )}
    </section>
  );
};

export default GoogleCalendarSettings;

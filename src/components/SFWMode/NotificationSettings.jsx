import React, { useState, useEffect } from 'react';
import {
  Smartphone, BellRing, Clock, Send, MessageCircle, ChevronRight, Info, AlarmClock, Sunrise, MoonStar, BellOff,
  Trophy, Sparkles,
} from 'lucide-react';
import { api } from '../../api';
import { pushSupported, isPushEnabled, enablePush, disablePush } from '../../push';
import Switch from './Switch';
import GoogleCalendarSettings from './GoogleCalendarSettings';
import './NotificationSettings.css';

const REMINDER_OPTIONS = [
  [5, '5 minutes'],
  [10, '10 minutes'],
  [15, '15 minutes'],
  [30, '30 minutes'],
  [60, '1 hour'],
  [120, '2 hours'],
  [1440, '1 day'],
];

const isIOS = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

const ic = { size: 18, strokeWidth: 1.75, 'aria-hidden': true };

const Msg = ({ m }) =>
  m ? (
    <p className={`fv-ns-msg ${m.ok ? 'ok' : 'err'}`} role={m.ok ? 'status' : 'alert'}>
      {m.text}
    </p>
  ) : null;

/** Settings page (notifications). Rendered in the main column / phone Settings tab. */
const browserTz = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; }
};

const TimeInput = ({ value, onChange, disabled, label }) => (
  <input
    type="time"
    className="fv-input fv-num fv-ns-time"
    value={value || ''}
    onChange={(e) => e.target.value && onChange(e.target.value)}
    disabled={disabled}
    aria-label={label}
  />
);

const NotificationSettings = ({ progressSettings, onSaveProgress, onOpenProgress }) => {
  const [progMsg, setProgMsg] = useState(null);
  const [progBusy, setProgBusy] = useState(false);
  const saveProgress = async (patch) => {
    setProgBusy(true);
    setProgMsg(null);
    try {
      await onSaveProgress(patch);
    } catch (err) {
      setProgMsg({ ok: false, text: err.message });
    } finally {
      setProgBusy(false);
    }
  };
  const [settings, setSettings] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState(null); // { ok, text }

  const supported = pushSupported();
  const [pushOn, setPushOn] = useState(null); // null = checking
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMsg, setPushMsg] = useState(null);

  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState(null);

  const iosNeedsInstall = isIOS() && !isStandalone();

  useEffect(() => {
    let alive = true;
    api.notifications
      .getSettings()
      .then((s) => alive && setSettings(s))
      .catch((err) => alive && setLoadError(err.message));
    if (supported) {
      isPushEnabled()
        .then((on) => alive && setPushOn(on))
        .catch(() => alive && setPushOn(false));
    }
    return () => {
      alive = false;
    };
  }, [supported]);

  const change = (key, value) => {
    setSettings((s) => ({ ...s, [key]: value }));
    setDirty(true);
    setSaveMsg(null);
  };

  const togglePush = async () => {
    setPushBusy(true);
    setPushMsg(null);
    try {
      if (pushOn) {
        await disablePush();
        setPushOn(false);
        setPushMsg({ ok: true, text: 'Push notifications turned off on this device.' });
      } else {
        await enablePush();
        setPushOn(true);
        setPushMsg({ ok: true, text: 'This device will now receive reminders.' });
      }
    } catch (err) {
      setPushMsg({ ok: false, text: err.message || 'Could not change push notifications.' });
    } finally {
      setPushBusy(false);
    }
  };

  const save = async () => {
    const saved = await api.notifications.saveSettings({
      enabled: !!settings.enabled,
      reminderEnabled: !!settings.reminderEnabled,
      reminderMinutes: Number(settings.reminderMinutes),
      atDue: !!settings.atDue,
      morningEnabled: !!settings.morningEnabled,
      morningTime: settings.morningTime,
      eveningEnabled: !!settings.eveningEnabled,
      eveningTime: settings.eveningTime,
      quietEnabled: !!settings.quietEnabled,
      quietStart: settings.quietStart,
      quietEnd: settings.quietEnd,
      timezone: browserTz(),
      telegramBotToken: (settings.telegramBotToken || '').trim(),
      telegramChatId: String(settings.telegramChatId || '').trim(),
    });
    setSettings(saved);
    setDirty(false);
    return saved;
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveMsg(null);
    try {
      await save();
      setSaveMsg({ ok: true, text: 'Saved.' });
    } catch (err) {
      setSaveMsg({ ok: false, text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestMsg(null);
    try {
      if (dirty) await save();
      const r = await api.notifications.test();
      const n = (r && r.sent && r.sent.push) || 0;
      const tg = !!(r && r.sent && r.sent.telegram);
      if (!n && !tg) {
        setTestMsg({ ok: false, text: 'Nothing was delivered. Turn on push for this device or set up Telegram.' });
      } else {
        const parts = [];
        if (n) parts.push(`${n} device${n === 1 ? '' : 's'}`);
        if (tg) parts.push('Telegram');
        setTestMsg({ ok: true, text: `Sent to ${parts.join(' and ')}.` });
      }
    } catch (err) {
      setTestMsg({ ok: false, text: err.message });
    } finally {
      setTesting(false);
    }
  };

  const reminderValue = settings ? Number(settings.reminderMinutes) : 15;
  const on = !!(settings && settings.enabled);
  const knownReminder = REMINDER_OPTIONS.some(([v]) => v === reminderValue);

  return (
    <div className="fv-view fv-settings">
      <header className="fv-view-head">
        <div className="fv-view-titles">
          <h1 className="fv-view-title">Settings</h1>
          <p className="fv-view-sub">Reminders are sent by your FocusVault server, even when the app is closed.</p>
        </div>
      </header>

      <div className="fv-view-body">
        {/* ---- This device ---- */}
        <h3 className="fv-group-title">This device</h3>
        <div className="fv-group">
          <div className="fv-group-row">
            <span className="fv-group-icon"><Smartphone {...ic} /></span>
            <span className="fv-group-text">
              <span className="fv-group-label">Push notifications</span>
              <span className="fv-group-sub">
                {!supported
                  ? 'Not supported in this browser'
                  : pushOn === null
                    ? 'Checking…'
                    : pushOn ? 'On for this device' : 'Off for this device'}
              </span>
            </span>
            {supported && (
              <Switch
                checked={!!pushOn}
                onChange={togglePush}
                disabled={pushBusy || pushOn === null}
                label="Push notifications on this device"
              />
            )}
          </div>
          {(iosNeedsInstall || !supported) && (
            <div className="fv-group-row note">
              <span className="fv-group-icon"><Info {...ic} /></span>
              <span className="fv-group-sub">
                On iPhone/iPad, open this page in Safari, use Share, then Add to Home Screen, and enable push from
                the home-screen app. Other devices need the https:// (Tailscale) address.
              </span>
            </div>
          )}
        </div>
        <Msg m={pushMsg} />

        {loadError && <p className="fv-ns-msg err">Couldn&apos;t load settings: {loadError}</p>}
        {!settings && !loadError && <div className="fv-skel-row" />}

        {settings && (
          <>
            {/* ---- Reminders ---- */}
            <h3 className="fv-group-title">Reminders</h3>
            <div className="fv-group">
              <div className="fv-group-row">
                <span className="fv-group-icon"><BellRing {...ic} /></span>
                <span className="fv-group-text">
                  <span className="fv-group-label">Send notifications</span>
                  <span className="fv-group-sub">Reminders and daily nudges from your FocusVault server</span>
                </span>
                <Switch checked={!!settings.enabled} onChange={(v) => change('enabled', v)} label="Send notifications" />
              </div>
              <div className={`fv-group-row${on ? '' : ' disabled'}`}>
                <span className="fv-group-icon"><AlarmClock {...ic} /></span>
                <span className="fv-group-text">
                  <span className="fv-group-label">At due time</span>
                  <span className="fv-group-sub">For tasks with a time, with Done and Snooze 1 h buttons</span>
                </span>
                <Switch checked={!!settings.atDue} onChange={(v) => change('atDue', v)} disabled={!on} label="Notify at due time" />
              </div>
              <div className={`fv-group-row${on ? '' : ' disabled'}`}>
                <span className="fv-group-icon"><Clock {...ic} /></span>
                <span className="fv-group-text">
                  <span className="fv-group-label">Heads-up before</span>
                  <span className="fv-group-sub">An extra reminder ahead of the due time</span>
                </span>
                {settings.reminderEnabled && (
                  <span className="fv-group-select">
                    <select
                      value={reminderValue}
                      onChange={(e) => change('reminderMinutes', Number(e.target.value))}
                      disabled={!on}
                      aria-label="How long before"
                    >
                      {!knownReminder && <option value={reminderValue}>{reminderValue} minutes</option>}
                      {REMINDER_OPTIONS.map(([v, label]) => (
                        <option key={v} value={v}>{label}</option>
                      ))}
                    </select>
                    <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
                  </span>
                )}
                <Switch checked={!!settings.reminderEnabled} onChange={(v) => change('reminderEnabled', v)} disabled={!on} label="Heads-up before the due time" />
              </div>
              <button type="button" className="fv-group-row action" onClick={handleTest} disabled={testing}>
                <span className="fv-group-icon"><Send {...ic} /></span>
                <span className="fv-group-text">
                  <span className="fv-group-label accent">{testing ? 'Sending…' : 'Send test notification'}</span>
                </span>
              </button>
            </div>
            <Msg m={testMsg} />

            {/* ---- Daily nudges ---- */}
            <h3 className="fv-group-title">Daily nudges</h3>
            <div className="fv-group">
              <div className={`fv-group-row${on ? '' : ' disabled'}`}>
                <span className="fv-group-icon"><Sunrise {...ic} /></span>
                <span className="fv-group-text">
                  <span className="fv-group-label">Morning plan</span>
                  <span className="fv-group-sub">What&apos;s due today and overdue, and a prompt to pick your top 3</span>
                </span>
                {settings.morningEnabled && (
                  <TimeInput value={settings.morningTime} onChange={(v) => change('morningTime', v)} disabled={!on} label="Morning plan time" />
                )}
                <Switch checked={!!settings.morningEnabled} onChange={(v) => change('morningEnabled', v)} disabled={!on} label="Morning plan" />
              </div>
              <div className={`fv-group-row${on ? '' : ' disabled'}`}>
                <span className="fv-group-icon"><MoonStar {...ic} /></span>
                <span className="fv-group-text">
                  <span className="fv-group-label">Evening review</span>
                  <span className="fv-group-sub">What you finished, and one tap to move the rest to tomorrow</span>
                </span>
                {settings.eveningEnabled && (
                  <TimeInput value={settings.eveningTime} onChange={(v) => change('eveningTime', v)} disabled={!on} label="Evening review time" />
                )}
                <Switch checked={!!settings.eveningEnabled} onChange={(v) => change('eveningEnabled', v)} disabled={!on} label="Evening review" />
              </div>
              <div className={`fv-group-row${on ? '' : ' disabled'}`}>
                <span className="fv-group-icon"><BellOff {...ic} /></span>
                <span className="fv-group-text">
                  <span className="fv-group-label">Quiet hours</span>
                  <span className="fv-group-sub">Nothing is sent; due reminders wait until quiet hours end</span>
                </span>
                <Switch checked={!!settings.quietEnabled} onChange={(v) => change('quietEnabled', v)} disabled={!on} label="Quiet hours" />
              </div>
              {settings.quietEnabled && (
                <div className={`fv-group-row fv-ns-sub${on ? '' : ' disabled'}`}>
                  <span className="fv-group-text">
                    <span className="fv-group-sub">From</span>
                  </span>
                  <TimeInput value={settings.quietStart} onChange={(v) => change('quietStart', v)} disabled={!on} label="Quiet hours start" />
                  <span className="fv-group-sub">to</span>
                  <TimeInput value={settings.quietEnd} onChange={(v) => change('quietEnd', v)} disabled={!on} label="Quiet hours end" />
                </div>
              )}
            </div>
            <p className="fv-ns-foot">Times use this device&apos;s time zone ({browserTz() || settings.timezone}).</p>

            {/* ---- Progress ---- */}
            {progressSettings && (
              <>
                <h3 className="fv-group-title">Progress</h3>
                <div className="fv-group">
                  <div className="fv-group-row">
                    <span className="fv-group-icon"><Trophy {...ic} /></span>
                    <span className="fv-group-text">
                      <span className="fv-group-label">XP and levels</span>
                      <span className="fv-group-sub">Earn XP for planning and finishing, a weekly goal and today&apos;s top 3</span>
                    </span>
                    <Switch
                      checked={!!progressSettings.enabled}
                      onChange={(v) => saveProgress({ enabled: v })}
                      disabled={progBusy}
                      label="XP and levels"
                    />
                  </div>
                  {progressSettings.enabled && (
                    <div className="fv-group-row">
                      <span className="fv-group-icon"><Sparkles {...ic} /></span>
                      <span className="fv-group-text">
                        <span className="fv-group-label">Celebrate level-ups</span>
                        <span className="fv-group-sub">A brief highlight when you reach a new level</span>
                      </span>
                      <Switch
                        checked={!!progressSettings.celebrate}
                        onChange={(v) => saveProgress({ celebrate: v })}
                        disabled={progBusy}
                        label="Celebrate level-ups"
                      />
                    </div>
                  )}
                  {progressSettings.enabled && onOpenProgress && (
                    <button type="button" className="fv-group-row action" onClick={onOpenProgress}>
                      <span className="fv-group-icon"><Trophy {...ic} /></span>
                      <span className="fv-group-text">
                        <span className="fv-group-label accent">View progress</span>
                      </span>
                      <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" className="fv-row-caret" />
                    </button>
                  )}
                </div>
                <Msg m={progMsg} />
              </>
            )}

            {/* ---- Integrations ---- */}
            <h3 className="fv-group-title">Integrations</h3>
            <GoogleCalendarSettings />

            {/* ---- Telegram ---- */}
            <h3 className="fv-group-title">Fallback</h3>
            <details className="fv-group fv-ns-details">
              <summary className="fv-group-row">
                <span className="fv-group-icon"><MessageCircle {...ic} /></span>
                <span className="fv-group-text">
                  <span className="fv-group-label">Telegram</span>
                  <span className="fv-group-sub">
                    {settings.telegramBotToken && settings.telegramChatId ? 'Configured' : 'Optional'}
                  </span>
                </span>
                <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" className="fv-details-caret" />
              </summary>
              <div className="fv-ns-details-body">
                <p className="fv-group-sub">
                  Also send reminders through a Telegram bot. Create one with <strong>@BotFather</strong>{' '}
                  (<code>/newbot</code>), message your bot once, then find your chat ID at{' '}
                  <code>api.telegram.org/bot&lt;TOKEN&gt;/getUpdates</code>.
                </p>
                <label className="fv-field">
                  <span className="fv-label">Bot token</span>
                  <input
                    type="password"
                    className="fv-input"
                    value={settings.telegramBotToken || ''}
                    onChange={(e) => change('telegramBotToken', e.target.value)}
                    placeholder="123456789:ABC…"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </label>
                <label className="fv-field">
                  <span className="fv-label">Chat ID</span>
                  <input
                    className="fv-input"
                    inputMode="numeric"
                    value={settings.telegramChatId || ''}
                    onChange={(e) => change('telegramChatId', e.target.value)}
                    placeholder="123456789"
                    autoComplete="off"
                  />
                </label>
              </div>
            </details>
          </>
        )}

        <Msg m={saveMsg} />
      </div>

      {(dirty || saving) && (
        <div className="fv-savebar" role="region" aria-label="Unsaved changes">
          <span>Unsaved changes</span>
          <button type="button" className="fv-btn fv-btn-primary sm" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      )}
    </div>
  );
};

export default NotificationSettings;

import React, { useState, useEffect } from 'react';
import Modal from '../common/Modal';
import { api } from '../../api';
import { pushSupported, isPushEnabled, enablePush, disablePush } from '../../push';
import './TaskForm.css';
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

const Msg = ({ m }) =>
  m ? (
    <p className={`fv-ns-msg ${m.ok ? 'ok' : 'err'}`} role={m.ok ? 'status' : 'alert'}>
      {m.text}
    </p>
  ) : null;

const NotificationSettings = ({ onClose }) => {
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
      reminderMinutes: Number(settings.reminderMinutes),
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
      onClose();
    } catch (err) {
      setSaveMsg({ ok: false, text: err.message });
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
        setTestMsg({ ok: false, text: 'Nothing was delivered. Turn on push above or set up Telegram.' });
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

  const footer = (
    <>
      <button type="button" className="fv-btn fv-btn-secondary" onClick={onClose}>
        Cancel
      </button>
      <button
        type="button"
        className="fv-btn fv-btn-primary"
        onClick={handleSave}
        disabled={!settings || saving}
      >
        {saving ? 'Saving…' : 'Save'}
      </button>
    </>
  );

  return (
    <Modal isOpen onClose={onClose} title="Notifications" footer={footer}>
      <div className="fv-ns">
        {/* ---- Push ---- */}
        <section className="fv-ns-section">
          <h3>Phone &amp; desktop push notifications</h3>
          <p className="fv-ns-desc">
            Reminders are sent by your FocusVault server, even when this app is closed. Turn this on
            separately on every device that should receive them.
          </p>

          {!supported ? (
            <p className="fv-ns-msg err">
              This browser doesn&apos;t support push notifications
              {iosNeedsInstall ? ' here — see the note below.' : '.'}
            </p>
          ) : (
            <div className="fv-ns-push">
              <span className={`fv-ns-status ${pushOn ? 'on' : 'off'}`}>
                {pushOn === null ? 'Checking…' : pushOn ? 'On for this device' : 'Off for this device'}
              </span>
              <button
                type="button"
                className={`fv-btn ${pushOn ? 'fv-btn-secondary' : 'fv-btn-primary'}`}
                onClick={togglePush}
                disabled={pushBusy || pushOn === null}
              >
                {pushBusy ? 'Please wait…' : pushOn ? 'Disable' : 'Enable on this device'}
              </button>
            </div>
          )}
          <Msg m={pushMsg} />

          <p className={`fv-ns-note${iosNeedsInstall ? ' highlight' : ''}`}>
            <strong>iPhone/iPad:</strong> push only works after opening this page in Safari and using
            Share → <em>Add to Home Screen</em>, then enabling it from the home-screen app.
          </p>
        </section>

        {loadError && <p className="fv-ns-msg err">Couldn&apos;t load settings: {loadError}</p>}
        {!settings && !loadError && <p className="fv-ns-desc">Loading settings…</p>}

        {settings && (
          <>
            {/* ---- Reminders ---- */}
            <section className="fv-ns-section">
              <h3>Reminders</h3>
              <label className="fv-inline-check">
                <input
                  type="checkbox"
                  className="fv-check"
                  checked={!!settings.enabled}
                  onChange={(e) => change('enabled', e.target.checked)}
                />
                Send reminders for tasks and notes
              </label>
              <label className="fv-field">
                <span className="fv-label">Remind me before a task is due</span>
                <select
                  className="fv-select"
                  value={settings.reminderMinutes}
                  onChange={(e) => change('reminderMinutes', Number(e.target.value))}
                  disabled={!settings.enabled}
                >
                  {REMINDER_OPTIONS.some(([v]) => v === Number(settings.reminderMinutes)) ? null : (
                    <option value={settings.reminderMinutes}>{settings.reminderMinutes} minutes</option>
                  )}
                  {REMINDER_OPTIONS.map(([v, label]) => (
                    <option key={v} value={v}>{label}</option>
                  ))}
                </select>
              </label>
              <div>
                <button
                  type="button"
                  className="fv-btn fv-btn-secondary"
                  onClick={handleTest}
                  disabled={testing}
                >
                  {testing ? 'Sending…' : 'Send test notification'}
                </button>
              </div>
              <Msg m={testMsg} />
            </section>

            {/* ---- Telegram ---- */}
            <details className="fv-ns-details">
              <summary>Telegram (optional fallback)</summary>
              <div className="fv-ns-details-body">
                <p className="fv-ns-desc">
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
    </Modal>
  );
};

export default NotificationSettings;

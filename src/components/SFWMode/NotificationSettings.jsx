import React, { useState, useEffect } from 'react';
import './NotificationSettings.css';

const NotificationSettings = ({ onClose }) => {
  const [settings, setSettings] = useState({
    telegramBotToken: '',
    telegramChatId: '',
    notificationsEnabled: false,
    reminderMinutes: 30
  });
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    const result = await window.api.notifications.getSettings();
    if (result.success) {
      setSettings(result.settings);
    }
  };

  const handleChange = (key, value) => {
    setSettings(prev => ({ ...prev, [key]: value }));
    setTestResult(null);
  };

  const handleTest = async () => {
    if (!settings.telegramBotToken || !settings.telegramChatId) {
      setTestResult({ success: false, message: 'Please enter Bot Token and Chat ID' });
      return;
    }

    setTesting(true);
    setTestResult(null);

    const result = await window.api.notifications.testTelegram(
      settings.telegramBotToken,
      settings.telegramChatId
    );

    setTesting(false);
    setTestResult({
      success: result.success,
      message: result.success ? 'Connection successful! Check your Telegram.' : result.error
    });
  };

  const handleSave = async () => {
    setSaving(true);
    await window.api.notifications.saveSettings(settings);
    setSaving(false);
    onClose();
  };

  return (
    <div className="notification-settings-overlay" onClick={onClose}>
      <div className="notification-settings-modal" onClick={e => e.stopPropagation()}>
        <div className="settings-header">
          <h2>Notification Settings</h2>
          <button onClick={onClose} className="settings-close-btn">&times;</button>
        </div>

        <div className="settings-content">
          <div className="settings-section">
            <h3>Telegram Setup</h3>
            <p className="settings-description">
              Get notifications on your phone via Telegram. Follow these steps:
            </p>
            <ol className="setup-steps">
              <li>Message <strong>@BotFather</strong> on Telegram</li>
              <li>Send <code>/newbot</code> and follow prompts</li>
              <li>Copy the bot token below</li>
              <li>Message your new bot, then visit:<br/>
                <code>api.telegram.org/bot[TOKEN]/getUpdates</code><br/>
                to find your Chat ID
              </li>
            </ol>
          </div>

          <div className="settings-section">
            <label className="settings-label">
              Bot Token
              <input
                type="text"
                value={settings.telegramBotToken}
                onChange={(e) => handleChange('telegramBotToken', e.target.value)}
                placeholder="123456789:ABCdefGHIjklMNOpqrsTUVwxyz"
                className="settings-input"
              />
            </label>

            <label className="settings-label">
              Chat ID
              <input
                type="text"
                value={settings.telegramChatId}
                onChange={(e) => handleChange('telegramChatId', e.target.value)}
                placeholder="123456789"
                className="settings-input"
              />
            </label>

            <button
              onClick={handleTest}
              disabled={testing}
              className="test-btn"
            >
              {testing ? 'Testing...' : 'Test Connection'}
            </button>

            {testResult && (
              <div className={`test-result ${testResult.success ? 'success' : 'error'}`}>
                {testResult.message}
              </div>
            )}
          </div>

          <div className="settings-section">
            <label className="settings-label checkbox-label">
              <input
                type="checkbox"
                checked={settings.notificationsEnabled}
                onChange={(e) => handleChange('notificationsEnabled', e.target.checked)}
              />
              Enable Telegram Notifications
            </label>

            <label className="settings-label">
              Remind me before due date (minutes)
              <select
                value={settings.reminderMinutes}
                onChange={(e) => handleChange('reminderMinutes', parseInt(e.target.value))}
                className="settings-select"
              >
                <option value={15}>15 minutes</option>
                <option value={30}>30 minutes</option>
                <option value={60}>1 hour</option>
                <option value={120}>2 hours</option>
                <option value={1440}>1 day</option>
              </select>
            </label>
          </div>
        </div>

        <div className="settings-footer">
          <button onClick={onClose} className="cancel-btn">Cancel</button>
          <button onClick={handleSave} disabled={saving} className="save-btn">
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default NotificationSettings;

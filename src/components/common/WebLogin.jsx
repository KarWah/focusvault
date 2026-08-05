import React, { useState } from 'react';
import './WebLogin.css';

const WebLogin = ({ onLogin }) => {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('Please enter a password');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const result = await window.api.vault.authenticate(password);
      if (result.success) {
        onLogin();
      } else {
        setError(result.error || 'Invalid password');
      }
    } catch (err) {
      setError('Connection failed. Is the app running on your PC?');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="web-login-container">
      <div className="web-login-card">
        <div className="web-login-header">
          <h1>FocusVault</h1>
          <p>Enter your vault password to continue</p>
        </div>

        <form onSubmit={handleSubmit} className="web-login-form">
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            className="web-login-input"
            autoFocus
            disabled={loading}
          />

          {error && <div className="web-login-error">{error}</div>}

          <button
            type="submit"
            className="web-login-btn"
            disabled={loading}
          >
            {loading ? 'Unlocking...' : 'Unlock'}
          </button>
        </form>

        <div className="web-login-footer">
          <p>Make sure your PC app is running</p>
        </div>
      </div>
    </div>
  );
};

export default WebLogin;

import React, { useState, useEffect } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import Modal from './Modal';
import './PasswordPrompt.css';

/**
 * Vault password prompt.
 * onSubmit(password) must resolve on success or throw an ApiError-like
 * { status, message, retryAfter? }.
 */
const PasswordPrompt = ({ isOpen, onClose, onSubmit, isFirstTime = false, initialError = '' }) => {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setPassword('');
      setConfirm('');
      setShow(false);
      setError(initialError);
    }
  }, [isOpen, initialError]);

  // Countdown only while rate-limited.
  const remaining = Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
  useEffect(() => {
    if (!isOpen || remaining <= 0) return undefined;
    const t = setInterval(() => {
      setTick((n) => n + 1);
      if (Date.now() >= lockedUntil) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  }, [isOpen, lockedUntil, remaining > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (busy || remaining > 0) return;
    setError('');
    if (isFirstTime) {
      if (password.length < 8) return setError('Password must be at least 8 characters.');
      if (password !== confirm) return setError('Passwords do not match.');
    } else if (!password) {
      return setError('Please enter your password.');
    }
    setBusy(true);
    try {
      await onSubmit(password);
      setPassword('');
      setConfirm('');
    } catch (err) {
      if (err && err.status === 429) {
        const secs = Number(err.retryAfter) || 30;
        setLockedUntil(Date.now() + secs * 1000);
        setError('Too many attempts.');
      } else if (err && err.status === 401) {
        setError('Incorrect password.');
      } else {
        setError((err && err.message) || 'Something went wrong.');
      }
      setPassword('');
      setConfirm('');
    } finally {
      setBusy(false);
    }
  };

  const fmt = (s) => (s >= 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="sm"
      className="fv-pw-modal"
      hideTitle
      title={isFirstTime ? 'Create password' : 'Unlock'}
    >
      <form className="fv-pw-form" onSubmit={handleSubmit} noValidate>
        <div className="fv-pw-icon" aria-hidden="true">
          <Lock size={20} strokeWidth={1.75} />
        </div>
        <p className="fv-pw-title">{isFirstTime ? 'Create a password' : 'Enter password'}</p>
        {isFirstTime && (
          <p className="fv-pw-hint">
            At least 8 characters. It cannot be recovered if you forget it.
          </p>
        )}
        <div className="fv-pw-field">
          <input
            data-autofocus="always"
            type={show ? 'text' : 'password'}
            className="fv-input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={isFirstTime ? 'new-password' : 'current-password'}
            placeholder="Password"
            aria-label="Password"
            disabled={busy}
          />
          <button
            type="button"
            className="fv-icon-btn fv-pw-toggle"
            onClick={() => setShow((v) => !v)}
            aria-label={show ? 'Hide password' : 'Show password'}
            aria-pressed={show}
          >
            {show ? <EyeOff size={16} strokeWidth={1.75} aria-hidden="true" /> : <Eye size={16} strokeWidth={1.75} aria-hidden="true" />}
          </button>
        </div>
        {isFirstTime && (
          <input
            type={show ? 'text' : 'password'}
            className="fv-input"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            placeholder="Confirm password"
            aria-label="Confirm password"
            disabled={busy}
          />
        )}
        {(error || remaining > 0) && (
          <p className="fv-pw-error" role="alert">
            {error}
            {remaining > 0 && ` Try again in ${fmt(remaining)}.`}
          </p>
        )}
        <button type="submit" className="fv-btn fv-btn-primary fv-pw-submit" disabled={busy || remaining > 0}>
          {busy ? 'Checking…' : isFirstTime ? 'Create' : 'Unlock'}
        </button>
      </form>
    </Modal>
  );
};

export default PasswordPrompt;

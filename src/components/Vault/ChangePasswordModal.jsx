import React, { useEffect, useRef, useState } from 'react';
import api from '../../api';
import { toast } from './Dialogs';

// Re-wraps the vault's data key under a new password (no files are re-encrypted).
export default function ChangePasswordModal({ onClose, onSessionExpired }) {
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const firstRef = useRef(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    firstRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [busy, onClose]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.next.length < 8) { setError('The new password must be at least 8 characters.'); return; }
    if (form.next !== form.confirm) { setError('The new passwords do not match.'); return; }
    if (form.next === form.current) { setError('Pick a password different from the current one.'); return; }
    setBusy(true);
    try {
      await api.vault.changePassword(form.current, form.next);
      toast('Vault password changed. Other devices were signed out.', { type: 'success' });
      onClose();
    } catch (err) {
      setBusy(false);
      if (err.status === 401 && /locked/i.test(err.message)) { onSessionExpired?.(); return; }
      setError(err.status === 429 && err.retryAfter ? `Too many attempts. Try again in ${err.retryAfter}s.` : err.message);
    }
  };

  return (
    <div className="vd-overlay" onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="vd-dialog" role="dialog" aria-modal="true" aria-labelledby="vlt-cp-title" onSubmit={submit}>
        <h3 className="vd-title" id="vlt-cp-title">Change vault password</h3>
        <p className="vd-message">Your files stay as they are; only the key that protects them is re-locked with the new password.</p>
        <label className="vd-field">
          <span>Current password</span>
          <input ref={firstRef} type="password" value={form.current} onChange={set('current')} autoComplete="current-password" required />
        </label>
        <label className="vd-field">
          <span>New password</span>
          <input type="password" value={form.next} onChange={set('next')} autoComplete="new-password" minLength={8} required />
        </label>
        <label className="vd-field">
          <span>Confirm new password</span>
          <input type="password" value={form.confirm} onChange={set('confirm')} autoComplete="new-password" required />
        </label>
        {error && <p className="vd-message vlt-cp-error" role="alert">{error}</p>}
        <div className="vd-actions">
          <button type="button" className="vd-btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="vd-btn vd-btn-primary" disabled={busy || !form.current || !form.next}>
            {busy ? 'Changing…' : 'Change password'}
          </button>
        </div>
      </form>
    </div>
  );
}

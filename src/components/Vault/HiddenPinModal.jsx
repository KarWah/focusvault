import React, { useEffect, useRef, useState } from 'react';
import { X, Lock, KeyRound, Delete } from 'lucide-react';
import api, { ApiError } from '../../api';
import './HiddenPinModal.css';

/**
 * PIN prompt for private files. The PIN is checked by the server; a correct PIN marks
 * the session hiddenUnlocked.
 * mode: 'verify' | 'setup' (no PIN yet) | 'change' (session already hiddenUnlocked)
 */
const HiddenPinModal = ({ mode, onSuccess, onClose, onSessionExpired }) => {
  const isNew = mode === 'setup' || mode === 'change';
  const [step, setStep] = useState('enter'); // 'enter' | 'confirm'
  const [pin, setPin] = useState('');
  const [firstPin, setFirstPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [waitUntil, setWaitUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const inputRef = useRef(null);

  const waiting = waitUntil > now;
  const secondsLeft = Math.ceil((waitUntil - now) / 1000);

  // Focus the hidden input for keyboard users; on touch the on-screen pad is used instead
  // (so the OS keyboard doesn't cover it).
  useEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches) inputRef.current?.focus();
  }, [step, busy, waiting]);

  useEffect(() => {
    if (!waitUntil) return undefined;
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n >= waitUntil) {
        setWaitUntil(0);
        setError('');
        clearInterval(t);
      }
    }, 500);
    return () => clearInterval(t);
  }, [waitUntil]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const handleError = async (e, wrongMsg) => {
    if (e instanceof ApiError && e.status === 429) {
      const secs = Number(e.retryAfter) || 30;
      setWaitUntil(Date.now() + secs * 1000);
      setNow(Date.now());
      setError(`Too many attempts. Try again in ${secs}s.`);
    } else if (e instanceof ApiError && e.status === 401) {
      // 401 on verify = wrong PIN, unless the vault session itself expired.
      try {
        const st = await api.vault.status();
        if (!st.unlocked) { onSessionExpired(); return; }
      } catch { /* ignore */ }
      setError(wrongMsg);
    } else if (e instanceof ApiError && e.status === 403) {
      setError('Unlock private files with your current PIN first.');
    } else {
      setError(e.message || 'Something went wrong');
    }
  };

  const submit = async (value) => {
    if (busy || waiting) return;
    if (!isNew) {
      setBusy(true);
      try {
        await api.vault.verifyPin(value);
        onSuccess();
        return;
      } catch (e) {
        await handleError(e, 'Incorrect PIN');
        setPin('');
      }
      setBusy(false);
      return;
    }
    if (step === 'enter') {
      setFirstPin(value);
      setPin('');
      setStep('confirm');
      return;
    }
    if (value !== firstPin) {
      setError('PINs do not match. Start again.');
      setPin('');
      setFirstPin('');
      setStep('enter');
      return;
    }
    setBusy(true);
    try {
      await api.vault.setPin(value);
      // Make sure this session can see private files right away.
      try { await api.vault.verifyPin(value); } catch { /* setPin may already unlock */ }
      onSuccess();
      return;
    } catch (e) {
      await handleError(e, 'Could not set PIN');
      setPin('');
      setFirstPin('');
      setStep('enter');
    }
    setBusy(false);
  };

  const onChange = (e) => {
    const v = e.target.value.replace(/\D/g, '').slice(0, 4);
    setPin(v);
    if (!waiting) setError('');
    if (v.length === 4) submit(v);
  };

  const press = (digit) => {
    if (busy || waiting) return;
    if (digit === 'del') { setPin((p) => p.slice(0, -1)); return; }
    const v = (pin + digit).slice(0, 4);
    setPin(v);
    setError('');
    if (v.length === 4) submit(v);
  };

  const title = isNew
    ? step === 'enter' ? (mode === 'change' ? 'New PIN' : 'Set a PIN for private files') : 'Confirm PIN'
    : 'Private files';
  const subtitle = isNew
    ? step === 'enter' ? 'Choose a 4-digit PIN' : 'Enter the same PIN again'
    : 'Enter your 4-digit PIN';

  return (
    <div className="pin-overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pin-modal" role="dialog" aria-modal="true" aria-label={title}>
        <button className="pin-close" onClick={onClose} aria-label="Close"><X /></button>
        <div className="pin-icon">{isNew ? <KeyRound /> : <Lock />}</div>
        <h2 className="pin-title">{title}</h2>
        <p className="pin-subtitle">{subtitle}</p>

        <label className="pin-field" onClick={() => inputRef.current?.focus()}>
          <input
            ref={inputRef}
            className="pin-input"
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            maxLength={4}
            value={pin}
            onChange={onChange}
            disabled={busy || waiting}
            aria-label="PIN"
          />
          <div className="pin-dots" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={`pin-dot${i < pin.length ? ' filled' : ''}${error ? ' err' : ''}`} />
            ))}
          </div>
        </label>

        <p className={`pin-msg${error ? ' pin-error' : ''}`}>
          {waiting ? `Too many attempts. Try again in ${secondsLeft}s.` : error || (busy ? 'Checking…' : '\u00a0')}
        </p>

        <div className="pin-pad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button key={d} type="button" onClick={() => press(d)} disabled={busy || waiting}>{d}</button>
          ))}
          <span />
          <button type="button" onClick={() => press('0')} disabled={busy || waiting}>0</button>
          <button type="button" onClick={() => press('del')} disabled={busy || waiting} aria-label="Delete digit"><Delete /></button>
        </div>
      </div>
    </div>
  );
};

export default HiddenPinModal;

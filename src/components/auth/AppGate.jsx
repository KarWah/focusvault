import React, { useCallback, useEffect, useState } from 'react';
import { ListChecks, Loader2 } from 'lucide-react';
import { api } from '../../api';
import './AppGate.css';

// Public (hosted) mode only: account login before the app renders. In local/Tailscale mode
// /api/auth/status reports required:false and this renders its children straight away.
export default function AppGate({ children }) {
  const [state, setState] = useState({ phase: 'checking' }); // checking | login | setup | ready | offline

  const check = useCallback(async () => {
    try {
      const s = await api.auth.status();
      if (!s.required || s.loggedIn) setState({ phase: 'ready' });
      else setState({ phase: s.setup ? 'login' : 'setup' });
    } catch {
      setState({ phase: 'offline' });
    }
  }, []);

  useEffect(() => {
    check();
    const onExpired = () => setState((st) => (st.phase === 'ready' ? { phase: 'login', expired: true } : st));
    window.addEventListener('fv:app-login', onExpired);
    return () => window.removeEventListener('fv:app-login', onExpired);
  }, [check]);

  if (state.phase === 'ready') return children;
  return (
    <div className="planner-theme fv-gate">
      {state.phase === 'checking' ? (
        <Loader2 className="fv-gate-spin" size={22} aria-label="Loading" />
      ) : state.phase === 'offline' ? (
        <div className="fv-gate-card">
          <Brand />
          <p className="fv-gate-sub">Can't reach the FocusVault server.</p>
          <button type="button" className="fv-btn fv-btn-primary fv-gate-submit" onClick={check}>Retry</button>
        </div>
      ) : (
        <LoginForm
          setup={state.phase === 'setup'}
          expired={!!state.expired}
          onDone={() => setState({ phase: 'ready' })}
        />
      )}
    </div>
  );
}

function Brand() {
  return (
    <div className="fv-gate-brand">
      <span className="fv-gate-logo"><ListChecks size={18} strokeWidth={2} /></span>
      <span>FocusVault</span>
    </div>
  );
}

function LoginForm({ setup, expired, onDone }) {
  const [form, setForm] = useState({ setupCode: '', username: '', password: '', confirm: '' });
  const [error, setError] = useState(expired ? 'Your session expired. Please log in again.' : '');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (setup && form.password !== form.confirm) { setError('Passwords do not match'); return; }
    setBusy(true);
    try {
      if (setup) await api.auth.setup(form.setupCode.trim(), form.username, form.password);
      else await api.auth.login(form.username, form.password);
      onDone();
    } catch (err) {
      setError(err.status === 429 && err.retryAfter ? `Too many attempts. Try again in ${err.retryAfter}s.` : err.message);
      setBusy(false);
    }
  };

  return (
    <form className="fv-gate-card" onSubmit={submit}>
      <Brand />
      <h1 className="fv-gate-title">{setup ? 'Create your account' : 'Welcome back'}</h1>
      <p className="fv-gate-sub">
        {setup
          ? 'This server is new. Enter the setup code from the server log to claim it.'
          : 'Log in to your FocusVault.'}
      </p>
      {setup && (
        <label className="fv-field">
          <span className="fv-label">Setup code</span>
          <input className="fv-input" value={form.setupCode} onChange={set('setupCode')} autoComplete="one-time-code"
            spellCheck={false} required autoFocus />
        </label>
      )}
      <label className="fv-field">
        <span className="fv-label">Username</span>
        <input className="fv-input" value={form.username} onChange={set('username')} autoComplete="username"
          autoCapitalize="none" spellCheck={false} required autoFocus={!setup} />
      </label>
      <label className="fv-field">
        <span className="fv-label">Password</span>
        <input className="fv-input" type="password" value={form.password} onChange={set('password')}
          autoComplete={setup ? 'new-password' : 'current-password'} minLength={setup ? 10 : undefined} required />
      </label>
      {setup && (
        <label className="fv-field">
          <span className="fv-label">Confirm password</span>
          <input className="fv-input" type="password" value={form.confirm} onChange={set('confirm')} autoComplete="new-password" required />
        </label>
      )}
      {error && <p className="fv-gate-error" role="alert">{error}</p>}
      <button type="submit" className="fv-btn fv-btn-primary fv-gate-submit" disabled={busy}>
        {busy ? <Loader2 className="fv-gate-spin" size={16} /> : setup ? 'Create account' : 'Log in'}
      </button>
    </form>
  );
}

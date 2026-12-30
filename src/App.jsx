import React, { useState, useEffect, useCallback, useRef } from 'react';
import TodoList from './components/Planner/TodoList';
import FileVault from './components/Vault/FileVault';
import PasswordPrompt from './components/common/PasswordPrompt';
import { api } from './api';
import AppGate from './components/auth/AppGate';
import { useBackLayer } from './backStack';
import './styles/global.css';
import './styles/planner-theme.css';
import './styles/vault-theme.css';

// Always starts on the todo dashboard. The vault is reached with Ctrl+Shift+L or a
// long-press on the "FocusVault" brand title (handled in TodoList -> onVaultRequest).
const Main = () => {
  const [view, setView] = useState('todo'); // 'todo' | 'vault'
  const [prompt, setPrompt] = useState(null); // null | { firstTime, error }
  const viewRef = useRef(view);
  viewRef.current = view;
  const checkingRef = useRef(false);

  const requestVault = useCallback(async () => {
    if (checkingRef.current || viewRef.current === 'vault') return;
    checkingRef.current = true;
    try {
      const status = await api.vault.status();
      if (status.unlocked) {
        setPrompt(null);
        setView('vault');
      } else {
        setPrompt({ firstTime: !status.setup, error: '' });
      }
    } catch (err) {
      setPrompt({ firstTime: false, error: err.message || 'Cannot reach the server.' });
    } finally {
      checkingRef.current = false;
    }
  }, []);

  const backToTodos = useCallback(() => {
    setPrompt(null);
    setView('todo');
  }, []);

  const lockVault = useCallback(async () => {
    try {
      await api.vault.lock();
    } catch {
      /* session may already be gone */
    }
    backToTodos();
  }, [backToTodos]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (!(e.ctrlKey && e.shiftKey && (e.code === 'KeyL' || e.key.toLowerCase() === 'l'))) return;
      e.preventDefault();
      if (viewRef.current === 'vault') lockVault();
      else requestVault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lockVault, requestVault]);

  const handlePasswordSubmit = useCallback(
    async (password) => {
      // Throws ApiError on failure; PasswordPrompt renders 401/429 nicely.
      if (prompt && prompt.firstTime) await api.vault.setup(password);
      else await api.vault.unlock(password);
      setPrompt(null);
      setView('vault');
    },
    [prompt]
  );

  const closePrompt = useCallback(() => setPrompt(null), []);

  // Back out of the vault locks it and returns to the todo list.
  useBackLayer(view === 'vault', lockVault);

  // Match the browser/PWA chrome to the todo theme (the vault may set its own).
  useEffect(() => {
    if (view !== 'todo') return;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', '#0c0c0e');
  }, [view]);

  if (view === 'vault') {
    return (
      <div className="vault-theme">
        <FileVault onLock={backToTodos} />
      </div>
    );
  }

  return (
    <div className="planner-theme">
      <TodoList onVaultRequest={requestVault} />
      <PasswordPrompt
        isOpen={!!prompt}
        isFirstTime={!!(prompt && prompt.firstTime)}
        initialError={(prompt && prompt.error) || ''}
        onClose={closePrompt}
        onSubmit={handlePasswordSubmit}
      />
    </div>
  );
};

// In public (hosted) mode AppGate shows the account login before anything else.
const App = () => (
  <AppGate>
    <Main />
  </AppGate>
);

export default App;

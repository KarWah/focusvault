import React, { useState, useEffect, useCallback } from 'react';
import TodoList from './components/SFWMode/TodoList';
import FileVault from './components/NSFWMode/FileVault';
import PasswordPrompt from './components/common/PasswordPrompt';
import WebLogin from './components/common/WebLogin';
import { MODE, SECRET_KEY_COMBO } from './utils/constants';
import './styles/global.css';
import './styles/sfw-theme.css';
import './styles/nsfw-theme.css';

// Detect if running in web/phone mode (no Electron API)
const IS_WEB = typeof window !== 'undefined' && !window.electronAPI;

const App = () => {
  const [currentMode, setCurrentMode] = useState(MODE.SFW);
  const [showPasswordPrompt, setShowPasswordPrompt] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isWebAuthenticated, setIsWebAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  // Check web authentication and app mode on mount
  useEffect(() => {
    const checkWebAuth = async () => {
      if (IS_WEB) {
        const hasAuth = sessionStorage.getItem('vault_auth');

        // Check the app mode set via Telegram bot
        if (window.api.app && window.api.app.getMode) {
          try {
            const mode = await window.api.app.getMode();
            if (mode === 'vault') {
              // Vault mode requires authentication
              if (hasAuth) {
                setIsWebAuthenticated(true);
                setIsAuthenticated(true);
                setCurrentMode(MODE.NSFW);
              } else {
                // Need to show login for vault
                setIsWebAuthenticated(false);
              }
            } else {
              // Todo mode - no auth required
              setIsWebAuthenticated(true);
              setCurrentMode(MODE.SFW);
            }
          } catch (e) {
            // Default to todo mode without auth
            setIsWebAuthenticated(true);
            setCurrentMode(MODE.SFW);
          }
        } else {
          // Default to todo mode without auth
          setIsWebAuthenticated(true);
        }
      }
      setIsLoading(false);
    };
    checkWebAuth();
  }, []);

  // Listen for secret key combination
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (
        e.ctrlKey === SECRET_KEY_COMBO.ctrlKey &&
        e.shiftKey === SECRET_KEY_COMBO.shiftKey &&
        e.key.toLowerCase() === SECRET_KEY_COMBO.key.toLowerCase()
      ) {
        e.preventDefault();
        if (currentMode === MODE.SFW && !isAuthenticated) {
          setShowPasswordPrompt(true);
        } else if (currentMode === MODE.NSFW) {
          handleLogout();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentMode, isAuthenticated]);

  const handlePasswordSubmit = async (password) => {
    try {
      const result = await window.api.vault.authenticate(password);
      if (result.success) {
        setIsAuthenticated(true);
        setCurrentMode(MODE.NSFW);
        return { success: true };
      }
      return { success: false, error: result.error };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const handleLogout = useCallback(async () => {
    await window.api.vault.logout();
    setIsAuthenticated(false);
    setCurrentMode(MODE.SFW);
  }, []);

  const themeClass = currentMode === MODE.SFW ? 'sfw-theme' : 'nsfw-theme';

  // Show loading state
  if (isLoading) {
    return <div className={themeClass} style={{ minHeight: '100vh' }} />;
  }

  // Show web login for unauthenticated web users
  if (IS_WEB && !isWebAuthenticated) {
    return (
      <div className={themeClass}>
        <WebLogin onLogin={async () => {
          setIsWebAuthenticated(true);
          // Check if we should switch to vault mode
          if (window.api.app && window.api.app.getMode) {
            try {
              const mode = await window.api.app.getMode();
              if (mode === 'vault') {
                setIsAuthenticated(true);
                setCurrentMode(MODE.NSFW);
              }
            } catch (e) {
              // Default to todo mode
            }
          }
        }} />
      </div>
    );
  }

  return (
    <div className={themeClass}>
      {currentMode === MODE.SFW ? (
        <TodoList />
      ) : (
        <FileVault onLogout={handleLogout} />
      )}

      <PasswordPrompt
        isOpen={showPasswordPrompt}
        onClose={() => setShowPasswordPrompt(false)}
        onSubmit={handlePasswordSubmit}
        isFirstTime={false}
      />
    </div>
  );
};

export default App;

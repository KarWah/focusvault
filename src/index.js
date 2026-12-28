import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/inter';
import App from './App';

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Service worker: app-shell cache + Web Push. Production builds only, secure contexts only
// (https via Tailscale, or localhost). Skipped inside the Electron shell, which talks to the
// local server directly and doesn't need offline caching or push.
const isElectron = /\bElectron\//.test(navigator.userAgent);
if (
  process.env.NODE_ENV === 'production' &&
  'serviceWorker' in navigator &&
  window.isSecureContext &&
  !isElectron
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('Service worker registration failed:', err);
    });
  });
}

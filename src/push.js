// Web Push helpers used by the notification settings UI.
import { api } from './api';

function isIOS() {
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true;
}

function base64UrlToUint8Array(base64Url) {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function pushSupported() {
  return typeof window !== 'undefined' &&
    window.isSecureContext === true &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;
}

async function getRegistration(timeoutMs = 10000) {
  // The worker is registered from index.js; wait for it to become active.
  let reg = await navigator.serviceWorker.getRegistration();
  if (!reg) {
    try {
      reg = await navigator.serviceWorker.register('/sw.js');
    } catch (e) {
      throw new Error('The service worker could not be registered, so push notifications are unavailable.');
    }
  }
  const ready = navigator.serviceWorker.ready;
  const timeout = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('The service worker did not start in time. Reload the page and try again.')), timeoutMs)
  );
  return Promise.race([ready, timeout]);
}

export async function isPushEnabled() {
  if (!pushSupported()) return false;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return false;
    const sub = await reg.pushManager.getSubscription();
    return Boolean(sub) && Notification.permission === 'granted';
  } catch (_) {
    return false;
  }
}

export async function enablePush() {
  if (!pushSupported()) {
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      throw new Error('Push notifications need a secure (HTTPS) connection. Open FocusVault through its Tailscale https:// address.');
    }
    if (isIOS() && !isStandalone()) {
      throw new Error('On iPhone/iPad, push notifications only work after adding FocusVault to the Home Screen (Share → Add to Home Screen) and opening it from there.');
    }
    throw new Error('This browser does not support push notifications.');
  }

  if (Notification.permission === 'denied') {
    throw new Error('Notifications are blocked for this site. Allow them in your browser/site settings and try again.');
  }
  const permission = Notification.permission === 'granted'
    ? 'granted'
    : await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(permission === 'denied'
      ? 'Notification permission was denied. Allow notifications in your browser/site settings to enable reminders.'
      : 'Notification permission was not granted.');
  }

  const reg = await getRegistration();

  let publicKey;
  try {
    ({ publicKey } = await api.notifications.pushKey());
  } catch (e) {
    throw new Error(`Could not get the push key from the server: ${e.message || e}`);
  }
  if (!publicKey) throw new Error('The server has no push key configured.');
  const applicationServerKey = base64UrlToUint8Array(publicKey);

  let sub = await reg.pushManager.getSubscription();
  // If an old subscription was made with a different key, replace it.
  if (sub && sub.options && sub.options.applicationServerKey) {
    const existing = new Uint8Array(sub.options.applicationServerKey);
    const same = existing.length === applicationServerKey.length &&
      existing.every((b, i) => b === applicationServerKey[i]);
    if (!same) {
      await sub.unsubscribe().catch(() => {});
      sub = null;
    }
  }
  if (!sub) {
    try {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
    } catch (e) {
      throw new Error(`The browser refused the push subscription: ${e.message || e}`);
    }
  }

  try {
    await api.notifications.subscribe(sub.toJSON());
  } catch (e) {
    throw new Error(`Could not register this device with the server: ${e.message || e}`);
  }
}

export async function disablePush() {
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return;
  const { endpoint } = sub;
  await sub.unsubscribe().catch(() => {});
  try {
    await api.notifications.unsubscribe(endpoint);
  } catch (e) {
    throw new Error(`Unsubscribed locally, but the server could not be updated: ${e.message || e}`);
  }
}

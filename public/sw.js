/* FocusVault service worker.
 * - Precaches the app shell (index + content-hashed bundles) for a fast start.
 * - Never touches /api/* (network only, never cached).
 * - Shows Web Push notifications and focuses/opens the app on click.
 *
 * The two placeholders below are filled in by webpack (see webpack.config.js).
 */
const CACHE_VERSION = '__CACHE_VERSION__';
const PRECACHE = __PRECACHE_MANIFEST__;
const CACHE = `focusvault-shell-${CACHE_VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith('focusvault-') && k !== CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

function isHashedAsset(pathname) {
  return /\.[0-9a-f]{8,}\.(js|css)$/.test(pathname);
}

async function networkFirstShell(request) {
  const cache = await caches.open(CACHE);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const response = await fetch(request, { signal: controller.signal });
    clearTimeout(timer);
    if (response.ok) cache.put('/', response.clone());
    return response;
  } catch (err) {
    const cached = await cache.match('/');
    if (cached) return cached;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // API: network only. Not calling respondWith lets the browser handle it normally.
  if (url.pathname.startsWith('/api/') || url.pathname === '/api') return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstShell(request));
    return;
  }
  if (isHashedAsset(url.pathname) || PRECACHE.includes(url.pathname)) {
    event.respondWith(cacheFirst(request));
  }
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (_) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'FocusVault';
  const options = {
    body: data.body || '',
    tag: data.tag || undefined,
    renotify: Boolean(data.tag),
    icon: '/icons/icon-192.png',
    badge: '/icons/maskable-192.png',
    data: { url: data.url || '/', todoId: data.todoId || null, title },
  };
  // Action buttons (e.g. Done / Snooze 1 h) are shown where supported (Android/desktop Chrome).
  if (Array.isArray(data.actions) && data.actions.length) {
    options.actions = data.actions.slice(0, 2).map((a) => ({ action: String(a.action), title: String(a.title) }));
  }
  event.waitUntil(self.registration.showNotification(title, options));
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callApi(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  let json = null;
  try { json = await res.json(); } catch (_) { /* ignore */ }
  if (!res.ok) throw new Error((json && json.error) || `HTTP ${res.status}`);
  return json;
}

// Brief confirmation that replaces the original notification, then disappears.
async function confirm(tag, title, body) {
  await self.registration.showNotification(title, {
    body: body || '', tag, silent: true, renotify: false,
    icon: '/icons/icon-192.png', badge: '/icons/maskable-192.png', data: { url: '/' },
  });
  await sleep(4000);
  const shown = await self.registration.getNotifications({ tag });
  shown.forEach((n) => { if (n.title === title) n.close(); });
}

async function handleAction(action, data, tag) {
  const id = data.todoId;
  const confirmTag = tag || `todo-${id}`;
  try {
    if (action === 'done') {
      const r = await callApi(`/api/todos/${id}/complete`);
      const xp = r && r.xpGained ? `+${r.xpGained} XP` : '';
      const next = r && r.rolledOver && r.dueDate ? `Next: ${r.dueDate}` : '';
      await confirm(confirmTag, `Done: ${data.title || 'task'}`, [xp, next].filter(Boolean).join(' · '));
    } else if (action === 'snooze') {
      const r = await callApi(`/api/todos/${id}/snooze`, { minutes: 60 });
      await confirm(confirmTag, `Snoozed: ${data.title || 'task'}`, r && r.dueTime ? `Reminding you at ${r.dueTime}` : '');
    }
  } catch (err) {
    await self.registration.showNotification('FocusVault', {
      body: `Couldn't update the task (${err.message}). Tap to open the app.`,
      tag: confirmTag, icon: '/icons/icon-192.png', badge: '/icons/maskable-192.png', data: { url: data.url || '/' },
    });
  }
}

async function openApp(url) {
  const target = new URL(url || '/', self.location.origin).href;
  const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of all) {
    if (new URL(client.url).origin === self.location.origin) {
      await client.focus();
      if (client.url !== target && 'navigate' in client) {
        try { await client.navigate(target); } catch (_) { /* ignore */ }
      }
      return;
    }
  }
  await self.clients.openWindow(target);
}

self.addEventListener('notificationclick', (event) => {
  const data = event.notification.data || {};
  const tag = event.notification.tag;
  event.notification.close();
  if (event.action && data.todoId) {
    event.waitUntil(handleAction(event.action, data, tag));
    return;
  }
  event.waitUntil(openApp(data.url));
});

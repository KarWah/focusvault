// Single client for the FocusVault server. See docs/API.md for the contract.
// Same-origin fetch; the vault session lives in an HttpOnly cookie.

export class ApiError extends Error {
  constructor(status, message, retryAfter) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

async function request(method, path, body) {
  const opts = { method, credentials: 'same-origin', headers: {} };
  if (body instanceof FormData) {
    opts.body = body;
  } else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(`/api${path}`, opts);
  } catch (e) {
    throw new ApiError(0, 'Cannot reach the FocusVault server');
  }
  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  const data = isJson ? await res.json() : null;
  if (!res.ok) {
    // Public mode: the app session expired or is missing -> App shows the login screen.
    if (res.status === 401 && data?.code === 'app_login') window.dispatchEvent(new Event('fv:app-login'));
    throw new ApiError(res.status, data?.error || `Request failed (${res.status})`, data?.retryAfter);
  }
  return data;
}

const get = (p) => request('GET', p);
const post = (p, b) => request('POST', p, b ?? {});
const patch = (p, b) => request('PATCH', p, b);
const put = (p, b) => request('PUT', p, b);
const del = (p, b) => request('DELETE', p, b);
const q = (path) => encodeURIComponent(path);

export const api = {
  client: () => get('/client'),

  auth: {
    status: () => get('/auth/status'),
    setup: (setupCode, username, password) => post('/auth/setup', { setupCode, username, password }),
    login: (username, password) => post('/auth/login', { username, password }),
    logout: () => post('/auth/logout'),
  },

  todos: {
    list: () => get('/todos'),
    create: (todo) => post('/todos', todo),
    update: (id, changes) => patch(`/todos/${id}`, changes),
    remove: (id) => del(`/todos/${id}`),
    complete: (id) => post(`/todos/${id}/complete`),
    undoComplete: (id) => post(`/todos/${id}/undo-complete`),
    snooze: (id, minutes = 60) => post(`/todos/${id}/snooze`, { minutes }),
    rescheduleOverdue: (to = 'tomorrow') => post('/todos/reschedule-overdue', { to }),
  },

  progress: {
    get: () => get('/progress'),
    saveSettings: (s) => put('/progress/settings', s),
    setTop3: (ids) => put('/progress/top3', { ids }),
  },

  events: {
    list: () => get('/events'),
    create: (event) => post('/events', event),
    update: (id, changes) => patch(`/events/${id}`, changes),
    remove: (id) => del(`/events/${id}`),
  },

  notifications: {
    getSettings: () => get('/notifications/settings'),
    saveSettings: (s) => put('/notifications/settings', s),
    test: () => post('/notifications/test'),
    pushKey: () => get('/push/key'),
    subscribe: (subscription) => post('/push/subscribe', { subscription }),
    unsubscribe: (endpoint) => post('/push/unsubscribe', { endpoint }),
  },

  google: {
    status: () => get('/google/status'),
    saveConfig: (c) => put('/google/config', c),              // { clientId?, clientSecret? }
    saveSettings: (s) => put('/google/settings', s),          // { syncTasks?, syncNotes?, visibleCalendars?, calendarId?, accessMode? }
    calendars: (refresh = false) => get(`/google/calendars${refresh ? '?refresh=1' : ''}`),
    connect: () => post('/google/connect'),                   // -> { url } (open it; Google redirects back)
    disconnect: () => post('/google/disconnect'),
    sync: () => post('/google/sync'),
    events: (from, to) => get(`/google/events?from=${from}&to=${to}`),
  },

  vault: {
    status: () => get('/vault/status'),
    setup: (password) => post('/vault/setup', { password }),
    unlock: (password) => post('/vault/unlock', { password }),
    lock: () => post('/vault/lock'),
    changePassword: (current, next) => post('/vault/password', { current, next }),
    setPin: (pin) => post('/vault/pin', { pin }),
    verifyPin: (pin) => post('/vault/pin/verify', { pin }),
    lockPrivate: () => post('/vault/pin/lock'),

    listFiles: (includeHidden = false) => get(`/vault/files${includeHidden ? '?hidden=1' : ''}`),
    contentUrl: (id, { download = false } = {}) =>
      `/api/vault/files/${id}/content${download ? '?download=1' : ''}`,
    thumbUrl: (id) => `/api/vault/files/${id}/thumb`,
    upload: (fileList, onProgress, { asset = false } = {}) => uploadFiles(fileList, onProgress, asset),
    importLocal: (paths, { asset = false } = {}) => post('/vault/import-local', { paths, asset }),
    listAssets: () => get('/vault/assets'),
    updateFile: (id, changes) => patch(`/vault/files/${id}`, changes),
    removeFile: (id) => del(`/vault/files/${id}`),
    bulk: (ids, action) => post('/vault/files/bulk', { ids, action }),

    getTheme: () => get('/vault/theme'),
    saveTheme: (theme) => put('/vault/theme', theme),
    createSticker: (s) => post('/vault/stickers', s),
    updateSticker: (id, changes) => patch(`/vault/stickers/${id}`, changes),
    removeSticker: (id) => del(`/vault/stickers/${id}`),
    clearStickers: () => del('/vault/stickers'),
  },

  local: {
    places: () => get('/local/places'),
    dir: (path) => get(`/local/dir?path=${q(path)}`),
    thumbUrl: (path) => `/api/local/thumb?path=${q(path)}`,
  },
};

// Upload with progress (fetch has no upload progress). onProgress(fraction 0..1).
function uploadFiles(fileList, onProgress, asset = false) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    for (const f of fileList) form.append('files', f, f.name);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/vault/files${asset ? '?asset=1' : ''}`);
    xhr.withCredentials = true;
    if (onProgress) {
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    }
    xhr.onload = () => {
      let data = null;
      try { data = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new ApiError(xhr.status, data?.error || `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new ApiError(0, 'Upload failed: cannot reach the server'));
    xhr.send(form);
  });
}

export default api;

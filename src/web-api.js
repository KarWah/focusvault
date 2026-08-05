// src/web-api.js

const IS_WEB = !window.api; // If window.api is missing, we are on Web/Phone
const API_URL = ''; // Relative path since we serve from same origin

if (IS_WEB) {
  console.log("📱 Running in Web Mode - Initializing API Bridge");

  // Initialize Telegram Web App if available
  if (window.Telegram && window.Telegram.WebApp) {
    const tg = window.Telegram.WebApp;
    tg.ready(); // Tell Telegram we're ready to show content
    tg.expand(); // Expand to full height

    // Apply Telegram theme colors if available
    if (tg.themeParams) {
      document.documentElement.style.setProperty('--tg-bg-color', tg.themeParams.bg_color || '#1a1b26');
    }

    console.log("✅ Telegram WebApp initialized");
  }

  // Helper for authenticated fetch
  const apiCall = async (endpoint, method = 'GET', body = null) => {
    const headers = { 'Content-Type': 'application/json' };
    
    // Get password from session storage (you need to build a login UI for this)
    const savedAuth = sessionStorage.getItem('vault_auth');
    if (savedAuth) headers['x-vault-auth'] = savedAuth;

    const options = { method, headers };
    if (body) options.body = JSON.stringify(body);

    const res = await fetch(`${API_URL}/api/${endpoint}`, options);
    if (res.status === 401 || res.status === 403) {
      // Handle logout / lock
      return { success: false, error: 'Unauthorized' };
    }
    return res.json();
  };

  // Mock the Electron API structure
  window.api = {
    todo: {
      getAll: async () => {
        const result = await apiCall('todos');
        // Return empty array on auth error instead of error object
        return Array.isArray(result) ? result : [];
      },
      create: (todo) => apiCall('todos', 'POST', todo),
      update: (id, updates) => apiCall(`todos/${id}`, 'PUT', updates),
      delete: (id) => apiCall(`todos/${id}`, 'DELETE'),
      getByDate: async (date) => {
        const todos = await apiCall('todos');
        // Handle auth error - return empty array
        if (!Array.isArray(todos)) return [];
        return todos.filter(t => t.dueDate === date);
      }
    },
    
    vault: {
      isAuthenticated: async () => {
        const auth = sessionStorage.getItem('vault_auth');
        return !!auth;
      },
      authenticate: async (password) => {
        const res = await apiCall('login', 'POST', { password });
        if (res.success) {
          sessionStorage.setItem('vault_auth', password);
        }
        return res;
      },
      getFiles: async (showHidden = false) => {
        const result = await apiCall(`files?showHidden=${showHidden}`);
        if (result.success) {
          return result;
        }
        return { success: true, files: [] };
      },
      // Hidden files
      toggleHidden: (fileId) => apiCall(`file/${fileId}/hidden`, 'PUT'),
      getHiddenCount: () => apiCall('hidden-count'),
      setHiddenPin: (pin) => apiCall('hidden-pin', 'POST', { pin }),
      verifyHiddenPin: (pin) => apiCall('hidden-pin/verify', 'POST', { pin }),
      hasHiddenPin: () => apiCall('hidden-pin/check'),
      getVideoStreamUrl: async (fileId) => {
        return { success: true, url: `/api/file/${fileId}` };
      },
      logout: async () => {
        sessionStorage.removeItem('vault_auth');
        return { success: true };
      },
      getTheme: () => Promise.resolve({
        success: true,
        theme: {
          colors: {
            primary: '#7c3aed',
            secondary: '#4f46e5',
            accent: '#ec4899',
            background: '#1a1b26',
            surface: '#24283b',
            text: '#c0caf5'
          },
          backgroundImage: null
        },
        stickers: []
      }),
      saveTheme: () => Promise.resolve({ success: true }),
      onRemoteUnlock: () => {},
      onRemoteLock: () => {},
      getFile: async (fileId) => {
        try {
          const res = await fetch(`${API_URL}/api/file/${fileId}`, {
            headers: { 'x-vault-auth': sessionStorage.getItem('vault_auth') || '' }
          });
          if (!res.ok) return { success: false, error: 'Failed to load file' };
          const blob = await res.blob();
          // Use blob URL for faster loading (no base64 conversion)
          const blobUrl = URL.createObjectURL(blob);
          return { success: true, file: { data: blobUrl, isBlobUrl: true } };
        } catch (e) {
          return { success: false, error: e.message };
        }
      },
      // Sticker operations (no-op on mobile for now)
      createSticker: () => Promise.resolve({ success: true, sticker: { id: Date.now() } }),
      updateSticker: () => Promise.resolve({ success: true }),
      deleteSticker: () => Promise.resolve({ success: true }),
      // File operations - web upload
      importFile: async (file) => {
        // This is called with a File object from input element
        if (!file) return { success: false, error: 'No file provided' };

        const formData = new FormData();
        formData.append('file', file);

        try {
          const headers = {};
          const savedAuth = sessionStorage.getItem('vault_auth');
          if (savedAuth) headers['x-vault-auth'] = savedAuth;

          const res = await fetch(`${API_URL}/api/upload`, {
            method: 'POST',
            headers,
            body: formData
          });

          if (!res.ok) {
            const error = await res.json();
            return { success: false, error: error.error || 'Upload failed' };
          }

          return res.json();
        } catch (e) {
          return { success: false, error: e.message };
        }
      },
      importFileFromPath: () => Promise.resolve({ success: false, error: 'Path import not available on web' }),
      deleteFile: (fileId) => apiCall(`file/${fileId}`, 'DELETE'),
    },

    // Calendar API - fully functional on web
    calendar: {
      getEvents: async () => {
        const result = await apiCall('events');
        return Array.isArray(result) ? result : [];
      },
      createEvent: (eventData) => apiCall('events', 'POST', eventData),
      deleteEvent: (id) => apiCall(`events/${id}`, 'DELETE')
    },

    // Stub other APIs
    notifications: { getSettings: () => Promise.resolve({}) },
    filePicker: { getPaths: () => Promise.resolve({}) },

    // App mode API for view switching
    app: {
      getMode: async () => {
        try {
          const res = await fetch(`${API_URL}/api/mode`);
          const data = await res.json();
          return data.mode || 'todo';
        } catch {
          return 'todo';
        }
      }
    }
  };
}
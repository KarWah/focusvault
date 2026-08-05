const { contextBridge, ipcRenderer } = require('electron');

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('api', {
  // TODO List APIs (No Change)
  todo: {
    getAll: () => ipcRenderer.invoke('todo:getAll'),
    create: (todo) => ipcRenderer.invoke('todo:create', todo),
    update: (id, updates) => ipcRenderer.invoke('todo:update', id, updates),
    delete: (id) => ipcRenderer.invoke('todo:delete', id),
    getByDate: (date) => ipcRenderer.invoke('todo:getByDate', date),
  },

  // Calendar APIs
  calendar: {
    getEvents: () => ipcRenderer.invoke('calendar:getEvents'),
    createEvent: (data) => ipcRenderer.invoke('calendar:createEvent', data),
    deleteEvent: (id) => ipcRenderer.invoke('calendar:deleteEvent', id),
  },

  // Vault Authentication APIs
  vault: {
    authenticate: (password) => ipcRenderer.invoke('vault:authenticate', password),
    logout: () => ipcRenderer.invoke('vault:logout'),
    isAuthenticated: () => ipcRenderer.invoke('vault:isAuthenticated'),
    importFile: () => ipcRenderer.invoke('vault:importFile'),
    importFileFromPath: (filePath) => ipcRenderer.invoke('vault:importFileFromPath', filePath),
    getFiles: (showHidden = false) => ipcRenderer.invoke('vault:getFiles', showHidden),
    getFile: (fileId) => ipcRenderer.invoke('vault:getFile', fileId),
    deleteFile: (fileId) => ipcRenderer.invoke('vault:deleteFile', fileId),
    getVideoStreamUrl: (fileId) => ipcRenderer.invoke('vault:getVideoStreamUrl', fileId),

    // Hidden files
    toggleHidden: (fileId) => ipcRenderer.invoke('vault:toggleHidden', fileId),
    getHiddenCount: () => ipcRenderer.invoke('vault:getHiddenCount'),
    setHiddenPin: (pin) => ipcRenderer.invoke('vault:setHiddenPin', pin),
    verifyHiddenPin: (pin) => ipcRenderer.invoke('vault:verifyHiddenPin', pin),
    hasHiddenPin: () => ipcRenderer.invoke('vault:hasHiddenPin'),
    
    // Theme customization
    getTheme: () => ipcRenderer.invoke('vault:getTheme'),
    saveTheme: (theme) => ipcRenderer.invoke('vault:saveTheme', theme),
    importThemeImage: (type) => ipcRenderer.invoke('vault:importThemeImage', type),
    loadImageFromPath: (filePath) => ipcRenderer.invoke('vault:loadImageFromPath', filePath),
    createSticker: (sticker) => ipcRenderer.invoke('vault:createSticker', sticker),
    updateSticker: (id, updates) => ipcRenderer.invoke('vault:updateSticker', id, updates),
    deleteSticker: (id) => ipcRenderer.invoke('vault:deleteSticker', id),
    clearStickers: () => ipcRenderer.invoke('vault:clearStickers'),

    // 💡 NEW: Listeners for Remote Unlock/Lock (The Bridge)
    onRemoteUnlock: (callback) => ipcRenderer.on('vault:remote-unlock', callback),
    onRemoteLock: (callback) => ipcRenderer.on('vault:remote-lock', callback),
  },

  // Notification APIs
  notifications: {
    getSettings: () => ipcRenderer.invoke('notifications:getSettings'),
    saveSettings: (settings) => ipcRenderer.invoke('notifications:saveSettings', settings),
    testTelegram: (botToken, chatId) => ipcRenderer.invoke('notifications:testTelegram', botToken, chatId),
    sendReminder: (todo) => ipcRenderer.invoke('notifications:sendReminder', todo),
  },

  // Custom File Picker APIs
  filePicker: {
    getPaths: () => ipcRenderer.invoke('filePicker:getPaths'),
    readDirectory: (dirPath) => ipcRenderer.invoke('filePicker:readDirectory', dirPath),
    getThumbnail: (filePath) => ipcRenderer.invoke('filePicker:getThumbnail', filePath),
  },
});
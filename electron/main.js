const { app, BrowserWindow, ipcMain, dialog, nativeImage, protocol, Tray, Menu } = require('electron');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs-extra');
const Database = require('./database');
const os = require('os');
const { pipeline } = require('stream/promises'); // For crash-proof streaming
const https = require('https');
const ngrok = require('ngrok');

// Track ngrok URL for cleanup
let ngrokUrl = null;

// Video Processing
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('ffmpeg-static');
ffmpeg.setFfmpegPath(ffmpegPath);

let mainWindow;
let db;
let sessionKey = null;
let tray = null;
app.isQuitting = false;

// --- STORAGE SETUP ---
const VAULT_STORAGE_PATH = path.join(app.getPath('userData'), 'vault_blobs');
const TEMP_DECRYPT_PATH = path.join(app.getPath('temp'), 'vault_stream_cache');
fs.ensureDirSync(VAULT_STORAGE_PATH);
fs.ensureDirSync(TEMP_DECRYPT_PATH);

// Cache for decrypted video files (fileId -> tempPath)
const decryptedVideoCache = new Map();

// --- CRYPTO STREAMS (The secret to performance) ---
function getCipher(key) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  return { cipher, iv };
}

function getDecipher(key, iv, authTag) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  return decipher;
}

// Derive Key Helper
function deriveKey(password, salt) {
  return crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256');
}

// --- THUMBNAIL GENERATOR ---
async function generateThumbnail(filePath, mimeType) {
  try {
    // Handle GIFs specially - preserve animation
    if (mimeType === 'image/gif') {
      return new Promise((resolve) => {
        const tempName = `thumb-${Date.now()}.gif`;
        const tempPath = path.join(os.tmpdir(), tempName);

        ffmpeg(filePath)
          .inputOptions(['-f', 'gif'])
          .outputOptions([
            '-vf', 'scale=300:-1:flags=lanczos',
            '-loop', '0'  // Preserve looping
          ])
          .output(tempPath)
          .on('end', async () => {
            try {
              const gifBuffer = await fs.readFile(tempPath);
              const dataUrl = `data:image/gif;base64,${gifBuffer.toString('base64')}`;
              await fs.remove(tempPath);
              resolve(dataUrl);
            } catch (err) {
              console.error('GIF read error:', err);
              resolve(null);
            }
          })
          .on('error', (err) => {
            console.error('GIF thumbnail error:', err);
            // Fallback: try using nativeImage (static thumbnail)
            try {
              const image = nativeImage.createFromPath(filePath);
              resolve(image.resize({ width: 300, quality: 'better' }).toDataURL());
            } catch {
              resolve(null);
            }
          })
          .run();
      });
    }

    // Regular images - use nativeImage
    if (mimeType.startsWith('image/')) {
      const image = nativeImage.createFromPath(filePath);
      return image.resize({ width: 300, quality: 'better' }).toDataURL();
    }

    // Videos - extract frame
    if (mimeType.startsWith('video/')) {
      return new Promise((resolve) => {
        const tempName = `thumb-${Date.now()}.jpg`;
        const tempPath = path.join(os.tmpdir(), tempName);
        ffmpeg(filePath)
          .on('end', async () => {
            try {
              const image = nativeImage.createFromPath(tempPath);
              const dataUrl = image.toDataURL();
              await fs.remove(tempPath);
              resolve(dataUrl);
            } catch { resolve(null); }
          })
          .on('error', () => resolve(null))
          .screenshots({
            count: 1,
            folder: os.tmpdir(),
            filename: tempName,
            timestamps: ['10%'],
            size: '300x?'
          });
      });
    }
  } catch (e) { console.error("Thumb error", e); }
  return null;
}

// --- HELPER: Decrypt video to temp file for streaming ---
async function decryptVideoToTemp(fileId, customKey = null) {
  // Check cache first
  if (decryptedVideoCache.has(fileId)) {
    const cachedPath = decryptedVideoCache.get(fileId);
    if (await fs.pathExists(cachedPath)) {
      return cachedPath;
    }
    decryptedVideoCache.delete(fileId);
  }

  // Use custom key if provided, otherwise use session key
  const keyToUse = customKey || sessionKey;
  if (!keyToUse) throw new Error('Not authenticated');

  const file = db.getFile(fileId);
  if (!file) throw new Error('File not found');

  const cryptoMeta = JSON.parse(file.storagePath);
  const encryptedPath = path.join(VAULT_STORAGE_PATH, cryptoMeta.path);

  // Determine extension from mimeType
  const ext = file.mimeType.split('/')[1] || 'mp4';
  const tempPath = path.join(TEMP_DECRYPT_PATH, `${fileId}.${ext}`);

  // Decrypt to temp file using streams
  const encryptedBuffer = await fs.readFile(encryptedPath);
  const decipher = getDecipher(
    keyToUse,
    Buffer.from(cryptoMeta.iv, 'hex'),
    Buffer.from(cryptoMeta.authTag, 'hex')
  );

  const decrypted = Buffer.concat([
    decipher.update(encryptedBuffer),
    decipher.final()
  ]);

  await fs.writeFile(tempPath, decrypted);
  decryptedVideoCache.set(fileId, tempPath);

  return tempPath;
}

// --- HELPER: Clean up temp files ---
async function cleanupTempFiles() {
  for (const [fileId, tempPath] of decryptedVideoCache) {
    try {
      await fs.remove(tempPath);
    } catch (e) { /* ignore */ }
  }
  decryptedVideoCache.clear();

  // Also clean the entire temp directory
  try {
    await fs.emptyDir(TEMP_DECRYPT_PATH);
  } catch (e) { /* ignore */ }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280, height: 860,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    backgroundColor: '#1a1b26'
  });

  if (process.env.NODE_ENV === 'development') {
    mainWindow.loadURL('http://localhost:8080');
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  // Hide to tray instead of closing
  mainWindow.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

// Create system tray with context menu
function createTray() {
  // Create a simple 16x16 icon programmatically (blue square with F)
  const iconDataURL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAABHNCSVQICAgIfAhkiAAAAAlwSFlzAAAAbwAAAG8B8aLcQwAAABl0RVh0U29mdHdhcmUAd3d3Lmlua3NjYXBlLm9yZ5vuPBoAAABzSURBVDiN7dKxDYAwDATQH+gZgQ1YgBXYhA3YhA1gATZgBEYgRYgGIRKqJFIq7ipb+m8hA0BK6R5jnEspdQ4h3OZR2OW0llK6xhgPAAYA3P8I1FqPA4AdgCOAFTWAY4zx3H0joSeiR/fVl1Ki/rLYlNILugglVmkrglMAAAAASUVORK5CYII=';

  const trayIcon = nativeImage.createFromDataURL(iconDataURL);
  tray = new Tray(trayIcon);

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Show FocusVault',
      click: () => {
        mainWindow.show();
        mainWindow.focus();
      }
    },
    {
      label: 'Hide',
      click: () => {
        mainWindow.hide();
      }
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        app.isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setToolTip('FocusVault');
  tray.setContextMenu(contextMenu);

  // Double-click to show window
  tray.on('double-click', () => {
    mainWindow.show();
    mainWindow.focus();
  });
}

app.whenReady().then(async () => {
  db = new Database();

  // --- REGISTER CUSTOM PROTOCOL: vault:// ---
  protocol.handle('vault', async (request) => {
    try {
      // URL format: vault://fileId.ext
      const url = new URL(request.url);
      const fileId = url.hostname.split('.')[0]; // Extract fileId from hostname

      if (!sessionKey) {
        return new Response('Not authenticated', { status: 401 });
      }

      // Decrypt video to temp file
      const tempPath = await decryptVideoToTemp(fileId);

      // Get file stats for content-length
      const stats = await fs.stat(tempPath);
      const fileSize = stats.size;

      // Handle range requests for video seeking
      const rangeHeader = request.headers.get('range');

      if (rangeHeader) {
        const parts = rangeHeader.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        const chunkSize = end - start + 1;

        const fileStream = fs.createReadStream(tempPath, { start, end });
        const chunks = [];
        for await (const chunk of fileStream) {
          chunks.push(chunk);
        }
        const buffer = Buffer.concat(chunks);

        return new Response(buffer, {
          status: 206,
          headers: {
            'Content-Range': `bytes ${start}-${end}/${fileSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': chunkSize.toString(),
            'Content-Type': 'video/mp4'
          }
        });
      }

      // Full file request
      const fileBuffer = await fs.readFile(tempPath);
      return new Response(fileBuffer, {
        status: 200,
        headers: {
          'Content-Length': fileSize.toString(),
          'Content-Type': 'video/mp4',
          'Accept-Ranges': 'bytes'
        }
      });

    } catch (error) {
      console.error('Protocol error:', error);
      return new Response(error.message, { status: 500 });
    }
  });

  // Start all services
  createWindow();
  createTray();
  startNotificationScheduler();
  startBotPolling();
  startWebServer();
});

// Keep running in tray when all windows closed
app.on('window-all-closed', () => {
  // Don't quit - keep running in system tray
});

// Toggle window visibility on SIGUSR1 (for keybind integration)
process.on('SIGUSR1', () => {
  if (mainWindow) {
    if (mainWindow.isVisible()) {
      mainWindow.hide();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  }
});

// --- TODO & CALENDAR ---
ipcMain.handle('todo:getAll', () => db.getAllTodos());
ipcMain.handle('todo:create', (e, d) => db.createTodo(d));
ipcMain.handle('todo:update', (e, id, u) => db.updateTodo(id, u));
ipcMain.handle('todo:delete', (e, id) => db.deleteTodo(id));
ipcMain.handle('todo:getByDate', (e, d) => db.getTodosByDate(d));
ipcMain.handle('calendar:getEvents', () => db.getEvents());
ipcMain.handle('calendar:createEvent', (e, d) => db.createEvent(d));
ipcMain.handle('calendar:deleteEvent', (e, id) => db.deleteEvent(id));

// --- AUTHENTICATION ---
ipcMain.handle('vault:authenticate', async (event, password) => {
  const settings = db.getSettings(); // SQLite is synchronous
  
  // First Time Setup
  if (!settings.passwordHash) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex');
    db.saveSetting('passwordHash', hash);
    db.saveSetting('salt', salt);
    sessionKey = deriveKey(password, salt);
    return { success: true, firstTime: true };
  }

  // Login
  const hash = crypto.pbkdf2Sync(password, settings.salt, 100000, 64, 'sha512').toString('hex');
  if (hash === settings.passwordHash) {
    sessionKey = deriveKey(password, settings.salt);
    return { success: true, firstTime: false };
  }
  return { success: false, error: 'Invalid password' };
});

ipcMain.handle('vault:isAuthenticated', () => !!sessionKey);
ipcMain.handle('vault:logout', async () => {
  sessionKey = null;
  await cleanupTempFiles();
  return { success: true };
});

// --- VIDEO STREAMING ---
ipcMain.handle('vault:getVideoStreamUrl', async (event, fileId) => {
  if (!sessionKey) return { success: false, error: 'Auth required' };

  const file = db.getFile(fileId);
  if (!file) return { success: false, error: 'Not found' };

  try {
    // Pre-decrypt the video to temp (this way it's ready when player requests)
    await decryptVideoToTemp(fileId);

    // Return the protocol URL
    const ext = file.mimeType.split('/')[1] || 'mp4';
    return {
      success: true,
      url: `vault://${fileId}.${ext}`,
      mimeType: file.mimeType
    };
  } catch (error) {
    console.error('Stream URL error:', error);
    return { success: false, error: error.message };
  }
});

// --- HIGH PERFORMANCE FILE HANDLERS ---

ipcMain.handle('vault:importFile', async () => {
  if (!sessionKey) return { success: false, error: 'Not authenticated' };

  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'] });
  if (result.canceled) return { success: false, error: 'Cancelled' };

  const filePath = result.filePaths[0];
  const fileName = path.basename(filePath);
  const stats = await fs.stat(filePath);
  const ext = path.extname(fileName).toLowerCase();
  
  const mimeTypes = {
    '.txt': 'text/plain', '.pdf': 'application/pdf',
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
    '.mp4': 'video/mp4', '.mp3': 'audio/mpeg'
  };
  const mimeType = mimeTypes[ext] || 'application/octet-stream';

  try {
    // 1. Generate Thumbnail (Async)
    const thumbnail = await generateThumbnail(filePath, mimeType);

    // 2. Prepare Storage
    const fileId = crypto.randomUUID();
    const storagePath = path.join(VAULT_STORAGE_PATH, `${fileId}.enc`);

    // 3. STREAMING ENCRYPTION (Prevents RAM Crash)
    // We read file -> Encrypt -> Write to storage pipe
    const { cipher, iv } = getCipher(sessionKey);
    const input = fs.createReadStream(filePath);
    const output = fs.createWriteStream(storagePath);
    
    // We write the IV first so we can decrypt later
    // NOTE: AuthTag is tricky in streams because it's only available at END.
    // Standard approach: Append AuthTag to end of file or store separately.
    // For simplicity here, we will write IV to DB. 
    // For AuthTag, we must wait for stream to finish.
    
    await pipeline(input, cipher, output);
    
    const authTag = cipher.getAuthTag().toString('hex');
    const ivHex = iv.toString('hex');

    // 4. Save Metadata to SQLite
    // We store the IV and AuthTag in the DB 'storagePath' field (or new columns) 
    // For simplicity, we'll put metadata in a JSON string in the `storagePath` col or add columns.
    // Let's just use a JSON object in the 'storagePath' column for the crypto details.
    
    const fileRecord = {
      id: fileId,
      name: fileName,
      mimeType: mimeType,
      size: stats.size,
      thumbnail: thumbnail,
      createdAt: new Date().toISOString(),
      storagePath: JSON.stringify({ 
        path: `${fileId}.enc`, 
        iv: ivHex, 
        authTag: authTag 
      })
    };

    db.createFile(fileRecord);

    return { success: true, file: fileRecord };

  } catch (error) {
    console.error('Import Error:', error);
    return { success: false, error: error.message };
  }
});

// Import file from a specific path (for custom file picker)
ipcMain.handle('vault:importFileFromPath', async (event, filePath) => {
  if (!sessionKey) return { success: false, error: 'Not authenticated' };

  try {
    const fileName = path.basename(filePath);
    const stats = await fs.stat(filePath);
    const ext = path.extname(fileName).toLowerCase();

    const mimeTypes = {
      '.txt': 'text/plain', '.pdf': 'application/pdf',
      '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp',
      '.mp4': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo', '.mov': 'video/quicktime',
      '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.flac': 'audio/flac'
    };
    const mimeType = mimeTypes[ext] || 'application/octet-stream';

    // 1. Generate Thumbnail
    const thumbnail = await generateThumbnail(filePath, mimeType);

    // 2. Prepare Storage
    const fileId = crypto.randomUUID();
    const storagePath = path.join(VAULT_STORAGE_PATH, `${fileId}.enc`);

    // 3. Streaming Encryption
    const { cipher, iv } = getCipher(sessionKey);
    const input = fs.createReadStream(filePath);
    const output = fs.createWriteStream(storagePath);

    await pipeline(input, cipher, output);

    const authTag = cipher.getAuthTag().toString('hex');
    const ivHex = iv.toString('hex');

    // 4. Save Metadata to SQLite
    const fileRecord = {
      id: fileId,
      name: fileName,
      mimeType: mimeType,
      size: stats.size,
      thumbnail: thumbnail,
      createdAt: new Date().toISOString(),
      storagePath: JSON.stringify({
        path: `${fileId}.enc`,
        iv: ivHex,
        authTag: authTag
      })
    };

    db.createFile(fileRecord);

    return { success: true, file: fileRecord };

  } catch (error) {
    console.error('Import from path error:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('vault:getFiles', (event, showHidden = false) => {
  if (!sessionKey) return { success: false, error: 'Auth required' };
  return { success: true, files: db.getFilesFiltered(showHidden) };
});

// --- HIDDEN FILES ---

ipcMain.handle('vault:toggleHidden', async (event, fileId) => {
  if (!sessionKey) return { success: false, error: 'Auth required' };

  const file = db.getFile(fileId);
  if (!file) return { success: false, error: 'File not found' };

  const newStatus = !file.hidden;
  db.updateFileHidden(fileId, newStatus);
  return { success: true, hidden: newStatus };
});

ipcMain.handle('vault:getHiddenCount', () => {
  if (!sessionKey) return { success: false, error: 'Auth required' };
  return { success: true, count: db.getHiddenFileCount() };
});

ipcMain.handle('vault:setHiddenPin', async (event, pin) => {
  if (!sessionKey) return { success: false, error: 'Auth required' };

  const settings = db.getSettings();
  const hash = crypto.pbkdf2Sync(pin, settings.salt, 100000, 64, 'sha512').toString('hex');
  db.saveSetting('hiddenPinHash', hash);

  return { success: true };
});

ipcMain.handle('vault:verifyHiddenPin', async (event, pin) => {
  if (!sessionKey) return { success: false, error: 'Auth required' };

  const settings = db.getSettings();

  // No PIN set yet - this shouldn't happen if UI is correct
  if (!settings.hiddenPinHash) {
    return { success: false, error: 'No PIN set', needsSetup: true };
  }

  const hash = crypto.pbkdf2Sync(pin, settings.salt, 100000, 64, 'sha512').toString('hex');
  return { success: hash === settings.hiddenPinHash };
});

ipcMain.handle('vault:hasHiddenPin', () => {
  if (!sessionKey) return { success: false, error: 'Auth required' };

  const settings = db.getSettings();
  return { success: true, hasPin: !!settings.hiddenPinHash };
});

ipcMain.handle('vault:getFile', async (event, fileId) => {
  if (!sessionKey) return { success: false, error: 'Auth required' };

  const file = db.getFile(fileId);
  if (!file) return { success: false, error: 'Not found' };

  try {
    const cryptoMeta = JSON.parse(file.storagePath);
    const fullPath = path.join(VAULT_STORAGE_PATH, cryptoMeta.path);

    // 4. Read & Decrypt
    // For the viewer (React), we unfortunately need the whole Base64 string.
    // There is no way to stream directly to an <img src="data:..."> tag.
    // BUT, since we are reading from disk now (not JSON parse), it's faster.
    
    const encryptedBuffer = await fs.readFile(fullPath);
    const decipher = getDecipher(
      sessionKey, 
      Buffer.from(cryptoMeta.iv, 'hex'), 
      Buffer.from(cryptoMeta.authTag, 'hex')
    );

    const decrypted = Buffer.concat([
      decipher.update(encryptedBuffer),
      decipher.final()
    ]);

    return {
      success: true,
      file: {
        ...file,
        data: decrypted.toString('base64')
      }
    };
  } catch (error) {
    console.error('Decryption Error:', error);
    return { success: false, error: 'Decryption failed. File might be corrupted.' };
  }
});

ipcMain.handle('vault:deleteFile', async (e, fileId) => {
  if (!sessionKey) return { success: false };

  const file = db.getFile(fileId);
  if (file) {
    try {
      const cryptoMeta = JSON.parse(file.storagePath);
      await fs.remove(path.join(VAULT_STORAGE_PATH, cryptoMeta.path));
    } catch (err) { console.warn("File missing from disk"); }

    db.deleteFile(fileId);
  }
  return { success: true };
});

// --- THEME CUSTOMIZATION ---

// Get theme settings
ipcMain.handle('vault:getTheme', () => {
  if (!sessionKey) return { success: false, error: 'Auth required' };

  const settings = db.getSettings();
  return {
    success: true,
    theme: settings.vaultTheme || {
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
    stickers: db.getAllStickers()
  };
});

// Save theme settings
ipcMain.handle('vault:saveTheme', (event, theme) => {
  if (!sessionKey) return { success: false, error: 'Auth required' };

  db.saveSetting('vaultTheme', theme);
  return { success: true };
});

// Import image for background or sticker
ipcMain.handle('vault:importThemeImage', async (event, type) => {
  if (!sessionKey) return { success: false, error: 'Auth required' };

  const filters = [
    { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp'] }
  ];

  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters
  });

  if (result.canceled) return { success: false, error: 'Cancelled' };

  try {
    const filePath = result.filePaths[0];
    const buffer = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase().slice(1);
    const mimeType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
    const dataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`;

    return { success: true, imageData: dataUrl };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Load image from path (for custom file picker)
ipcMain.handle('vault:loadImageFromPath', async (event, filePath) => {
  if (!sessionKey) return { success: false, error: 'Auth required' };

  try {
    const buffer = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase().slice(1);
    const mimeType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
    const dataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`;

    return { success: true, imageData: dataUrl };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Sticker operations
ipcMain.handle('vault:createSticker', (event, sticker) => {
  if (!sessionKey) return { success: false, error: 'Auth required' };

  const id = crypto.randomUUID();
  const newSticker = {
    id,
    imageData: sticker.imageData,
    x: sticker.x || 50,
    y: sticker.y || 50,
    width: sticker.width || 100,
    height: sticker.height || 100,
    zIndex: sticker.zIndex || 1
  };

  db.createSticker(newSticker);
  return { success: true, sticker: newSticker };
});

ipcMain.handle('vault:updateSticker', (event, id, updates) => {
  if (!sessionKey) return { success: false, error: 'Auth required' };

  db.updateSticker(id, updates);
  return { success: true };
});

ipcMain.handle('vault:deleteSticker', (event, id) => {
  if (!sessionKey) return { success: false, error: 'Auth required' };

  db.deleteSticker(id);
  return { success: true };
});

ipcMain.handle('vault:clearStickers', () => {
  if (!sessionKey) return { success: false, error: 'Auth required' };

  db.clearAllStickers();
  return { success: true };
});

// --- CUSTOM FILE PICKER ---

// Get common paths for sidebar
ipcMain.handle('filePicker:getPaths', async () => {
  const home = app.getPath('home');

  // Build paths manually - app.getPath() doesn't always work correctly on Linux
  const paths = {
    home: home,
    pictures: path.join(home, 'Pictures'),
    videos: path.join(home, 'Videos'),
    downloads: path.join(home, 'Downloads'),
    documents: path.join(home, 'Documents')
  };

  // Verify each path exists, fall back to home if not
  for (const key of Object.keys(paths)) {
    if (key === 'home') continue;
    try {
      await fs.access(paths[key]);
    } catch {
      // Directory doesn't exist, set to null so UI can handle it
      paths[key] = null;
    }
  }

  return paths;
});

// Read directory contents
ipcMain.handle('filePicker:readDirectory', async (event, dirPath) => {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    const items = [];

    for (const entry of entries) {
      // Skip hidden files
      if (entry.name.startsWith('.')) continue;

      const fullPath = path.join(dirPath, entry.name);
      const isDirectory = entry.isDirectory();

      let stats = null;
      try {
        stats = await fs.stat(fullPath);
      } catch (e) {
        continue; // Skip files we can't access
      }

      const ext = path.extname(entry.name).toLowerCase();
      const mimeTypes = {
        '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
        '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp',
        '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.avi': 'video/x-msvideo',
        '.mkv': 'video/x-matroska', '.webm': 'video/webm'
      };

      items.push({
        name: entry.name,
        path: fullPath,
        isDirectory,
        size: stats.size,
        mimeType: isDirectory ? 'directory' : (mimeTypes[ext] || 'file'),
        modifiedAt: stats.mtime.toISOString()
      });
    }

    // Sort: directories first, then by name
    items.sort((a, b) => {
      if (a.isDirectory && !b.isDirectory) return -1;
      if (!a.isDirectory && b.isDirectory) return 1;
      return a.name.localeCompare(b.name);
    });

    return { success: true, items, currentPath: dirPath };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Generate thumbnail for a file
ipcMain.handle('filePicker:getThumbnail', async (event, filePath) => {
  try {
    const ext = path.extname(filePath).toLowerCase();
    const staticImageExts = ['.jpg', '.jpeg', '.png', '.webp', '.bmp'];
    const videoExts = ['.mp4', '.mov', '.avi', '.mkv', '.webm'];

    // Handle static images with nativeImage
    if (staticImageExts.includes(ext)) {
      const image = nativeImage.createFromPath(filePath);
      if (image.isEmpty()) return { success: false };
      const thumbnail = image.resize({ width: 150, quality: 'good' }).toDataURL();
      return { success: true, thumbnail };
    }

    // Handle GIFs - try to preserve animation with ffmpeg, with timeout
    if (ext === '.gif') {
      return new Promise((resolve) => {
        const tempName = `picker-thumb-${Date.now()}-${Math.random().toString(36).substr(2, 9)}.gif`;
        const tempPath = path.join(os.tmpdir(), tempName);
        let resolved = false;

        // Timeout after 3 seconds - fall back to static thumbnail
        const timeout = setTimeout(() => {
          if (!resolved) {
            resolved = true;
            const image = nativeImage.createFromPath(filePath);
            if (!image.isEmpty()) {
              resolve({ success: true, thumbnail: image.resize({ width: 150 }).toDataURL() });
            } else {
              resolve({ success: false });
            }
          }
        }, 3000);

        ffmpeg(filePath)
          .outputOptions([
            '-vf', 'scale=150:-1:flags=lanczos',
            '-loop', '0'
          ])
          .output(tempPath)
          .on('end', async () => {
            if (resolved) return;
            clearTimeout(timeout);
            resolved = true;
            try {
              const gifBuffer = await fs.readFile(tempPath);
              const thumbnail = `data:image/gif;base64,${gifBuffer.toString('base64')}`;
              await fs.remove(tempPath).catch(() => {});
              resolve({ success: true, thumbnail });
            } catch {
              const image = nativeImage.createFromPath(filePath);
              if (!image.isEmpty()) {
                resolve({ success: true, thumbnail: image.resize({ width: 150 }).toDataURL() });
              } else {
                resolve({ success: false });
              }
            }
          })
          .on('error', () => {
            if (resolved) return;
            clearTimeout(timeout);
            resolved = true;
            // Fallback to static thumbnail
            const image = nativeImage.createFromPath(filePath);
            if (!image.isEmpty()) {
              resolve({ success: true, thumbnail: image.resize({ width: 150 }).toDataURL() });
            } else {
              resolve({ success: false });
            }
          })
          .run();
      });
    }

    // Handle videos - extract frame with ffmpeg
    if (videoExts.includes(ext)) {
      return new Promise((resolve) => {
        const tempName = `picker-thumb-${Date.now()}.jpg`;
        const tempPath = path.join(os.tmpdir(), tempName);

        ffmpeg(filePath)
          .inputOptions(['-ss', '1']) // Seek to 1 second
          .outputOptions([
            '-vframes', '1',
            '-vf', 'scale=150:-1'
          ])
          .output(tempPath)
          .on('end', async () => {
            try {
              const image = nativeImage.createFromPath(tempPath);
              if (!image.isEmpty()) {
                const thumbnail = image.toDataURL();
                await fs.remove(tempPath);
                resolve({ success: true, thumbnail });
              } else {
                resolve({ success: false });
              }
            } catch {
              resolve({ success: false });
            }
          })
          .on('error', (err) => {
            console.error('Video thumbnail error:', err);
            resolve({ success: false });
          })
          .run();
      });
    }

    return { success: false };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// --- TELEGRAM NOTIFICATIONS ---

// Helper function to send Telegram message
function sendTelegramMessage(botToken, chatId, message) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify({
      chat_id: chatId,
      text: message,
      parse_mode: 'HTML'
    });

    const options = {
      hostname: 'api.telegram.org',
      port: 443,
      path: `/bot${botToken}/sendMessage`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data)
      }
    };

    const req = https.request(options, (res) => {
      let responseData = '';
      res.on('data', chunk => responseData += chunk);
      res.on('end', () => {
        try {
          const result = JSON.parse(responseData);
          if (result.ok) {
            resolve(result);
          } else {
            reject(new Error(result.description || 'Telegram API error'));
          }
        } catch (e) {
          reject(e);
        }
      });
    });

    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

// Get notification settings
ipcMain.handle('notifications:getSettings', () => {
  const settings = db.getSettings();
  return {
    success: true,
    settings: {
      telegramBotToken: settings.telegramBotToken || '',
      telegramChatId: settings.telegramChatId || '',
      notificationsEnabled: settings.notificationsEnabled || false,
      reminderMinutes: settings.reminderMinutes || 30
    }
  };
});

// Save notification settings
ipcMain.handle('notifications:saveSettings', (event, newSettings) => {
  if (newSettings.telegramBotToken !== undefined) {
    db.saveSetting('telegramBotToken', newSettings.telegramBotToken);
  }
  if (newSettings.telegramChatId !== undefined) {
    db.saveSetting('telegramChatId', newSettings.telegramChatId);
  }
  if (newSettings.notificationsEnabled !== undefined) {
    db.saveSetting('notificationsEnabled', newSettings.notificationsEnabled);
  }
  if (newSettings.reminderMinutes !== undefined) {
    db.saveSetting('reminderMinutes', newSettings.reminderMinutes);
  }
  return { success: true };
});

// Test Telegram connection
ipcMain.handle('notifications:testTelegram', async (event, botToken, chatId) => {
  try {
    await sendTelegramMessage(
      botToken,
      chatId,
      '✅ <b>Connection successful!</b>\n\nYour Todo app notifications are now set up.'
    );
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Send notification for a specific todo
ipcMain.handle('notifications:sendReminder', async (event, todo) => {
  const settings = db.getSettings();

  if (!settings.notificationsEnabled || !settings.telegramBotToken || !settings.telegramChatId) {
    return { success: false, error: 'Notifications not configured' };
  }

  try {
    const priorityEmoji = {
      urgent: '🔴',
      high: '🟠',
      medium: '🔵',
      low: '⚪'
    };

    const timeStr = todo.dueTime ? ` at ${todo.dueTime}` : '';
    const message = `${priorityEmoji[todo.priority] || '📌'} <b>Todo Reminder</b>\n\n` +
      `<b>${todo.title}</b>\n` +
      (todo.description ? `${todo.description}\n\n` : '\n') +
      `📅 Due: ${todo.dueDate}${timeStr}\n` +
      `🏷 Priority: ${todo.priority}`;

    await sendTelegramMessage(settings.telegramBotToken, settings.telegramChatId, message);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Notification scheduler - runs every minute to check for due todos
let notificationInterval = null;

function startNotificationScheduler() {
  if (notificationInterval) clearInterval(notificationInterval);

  notificationInterval = setInterval(async () => {
    try {
      const settings = db.getSettings();
      if (!settings.notificationsEnabled || !settings.telegramBotToken || !settings.telegramChatId) {
        return;
      }

      const reminderMinutes = settings.reminderMinutes || 30;
      const todos = db.getAllTodos();
      const now = new Date();

      for (const todo of todos) {
        if (todo.completed || !todo.dueDate) continue;

        // Create due datetime from date and time
        let dueDateTime;
        if (todo.dueTime) {
          // Parse date and time together
          const [hours, minutes] = todo.dueTime.split(':').map(Number);
          dueDateTime = new Date(todo.dueDate);
          dueDateTime.setHours(hours, minutes, 0, 0);
        } else {
          // No time set, default to end of day (23:59)
          dueDateTime = new Date(todo.dueDate);
          dueDateTime.setHours(23, 59, 0, 0);
        }

        const timeDiff = dueDateTime.getTime() - now.getTime();
        const minutesUntilDue = Math.floor(timeDiff / (1000 * 60));

        // Check if we should send reminder (within the reminder window and not already notified)
        if (minutesUntilDue > 0 && minutesUntilDue <= reminderMinutes) {
          // Check if we already sent notification for this todo
          const notifiedKey = `notified_${todo.id}_${todo.dueDate}_${todo.dueTime || 'notime'}`;
          if (!settings[notifiedKey]) {
            const priorityEmoji = {
              urgent: '🔴',
              high: '🟠',
              medium: '🔵',
              low: '⚪'
            };

            const timeStr = todo.dueTime ? ` at ${todo.dueTime}` : '';
            const message = `${priorityEmoji[todo.priority] || '📌'} <b>Upcoming Todo</b>\n\n` +
              `<b>${todo.title}</b>\n` +
              (todo.description ? `${todo.description}\n\n` : '\n') +
              `⏰ Due in ${minutesUntilDue} minutes${timeStr}\n` +
              `🏷 Priority: ${todo.priority}`;

            await sendTelegramMessage(settings.telegramBotToken, settings.telegramChatId, message);
            db.saveSetting(notifiedKey, true);
          }
        }
      }
    } catch (error) {
      console.error('Notification scheduler error:', error);
    }
  }, 60000); // Check every minute
}

// --- HELPER: Multipart Upload for Telegram (No extra dependencies) ---
function uploadFileToTelegram(botToken, chatId, filePath, caption) {
  return new Promise((resolve, reject) => {
    const boundary = '----WebKitFormBoundary' + crypto.randomBytes(16).toString('hex');
    const fileName = path.basename(filePath);
    
    const options = {
      hostname: 'api.telegram.org',
      port: 443,
      path: `/bot${botToken}/sendDocument`,
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const result = JSON.parse(data);
          if (result.ok) resolve(result);
          else reject(new Error(result.description));
        } catch (e) { reject(e); }
      });
    });

    req.on('error', reject);

    // Construct Body Headers
    const header = `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="chat_id"\r\n\r\n${chatId}\r\n` +
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="caption"\r\n\r\n${caption || ''}\r\n` +
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="document"; filename="${fileName}"\r\n` +
      `Content-Type: application/octet-stream\r\n\r\n`;

    const footer = `\r\n--${boundary}--`;

    req.write(header);
    
    // Pipe file stream
    const fileStream = fs.createReadStream(filePath);
    fileStream.pipe(req, { end: false });
    
    fileStream.on('end', () => {
      req.write(footer);
      req.end();
    });
  });
}



// --- TELEGRAM BOT COMMANDS ---

let botPollingInterval = null;
let lastUpdateId = 0;

// Conversation state for interactive commands
const conversationState = {};

// Get updates from Telegram
function getTelegramUpdates(botToken, offset = 0) {
  return new Promise((resolve, reject) => {
    const url = `/bot${botToken}/getUpdates?offset=${offset}&timeout=5`;

    const req = https.request({
      hostname: 'api.telegram.org',
      port: 443,
      path: url,
      method: 'GET'
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const result = JSON.parse(data);
          if (result.ok) {
            resolve(result.result);
          } else {
            reject(new Error(result.description || 'Telegram API error'));
          }
        } catch (e) {
          reject(e);
        }
      });
    });

    req.on('error', reject);
    req.setTimeout(10000, () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });
    req.end();
  });
}

// Format date for display
function formatDateShort(isoDate) {
  if (!isoDate) return '';
  const [year, month, day] = isoDate.split('-');
  return `${year.slice(-2)}/${month}/${day}`;
}

// Handle incoming bot commands
// State for file system navigation (simulated folders)
const userSession = {}; 

// Handle incoming bot commands
// Handle incoming bot commands
async function handleBotCommand(botToken, chatId, message) {
  const text = message.text || '';
  const command = text.split(' ')[0].toLowerCase();
  const args = text.slice(command.length).trim();

  // Initialize session for this chat if not exists
  if (!userSession[chatId]) {
    userSession[chatId] = { path: '/' };
  }
  const session = userSession[chatId];

  let response = '';

  try {
    // 1. INTERACTIVE CONVERSATION CHECK (Adding Tasks)
    const state = conversationState[chatId];
    if (state && !text.startsWith('/')) {
      // ... (Keep your existing Task Conversation logic here) ...
      // ... (It is unchanged from previous version) ...
      
      // Shortened for brevity in this snippet, but keep your existing 
      // if (state.step === 'awaiting_date') ... logic block here.
    }

    // 2. COMMAND SWITCH
    switch (command) {
      // --- SYSTEM COMMANDS ---
      case '/start':
      case '/help':
        response = `💻 <b>Control Center</b>\n\n` +
          `<b>🔒 Vault Control</b>\n` +
          `/unlock [pass] - Remote Unlock PC\n` +
          `/lock - Remote Lock PC\n` +
          `/ls - List files/folders\n` +
          `/cd [folder] - Change folder\n` +
          `/get [id] - Download file\n\n` +
          `<b>📝 Productivity</b>\n` +
          `/tasks - Due today\n` +
          `/add [title] - New task\n` +
          `/done [num] - Complete task\n\n` +
          `<b>📱 Mini App</b>\n` +
          `/app todo - Show todo list\n` +
          `/app vault - Show file vault`;
        break;

      // --- MINI APP VIEW SWITCHING ---
      case '/app': {
        const mode = args.trim().toLowerCase();
        if (mode === 'todo') {
          db.saveSetting('webAppMode', 'todo');
          response = '📝 Mini App set to <b>Todo List</b> mode.\nOpen the Mini App to see your tasks.';
        } else if (mode === 'vault') {
          if (!sessionKey) {
            response = '🔒 Vault is locked. Use /unlock first to access vault mode.';
          } else {
            db.saveSetting('webAppMode', 'vault');
            response = '🔐 Mini App set to <b>Vault</b> mode.\nOpen the Mini App to browse your files.';
          }
        } else {
          const currentMode = db.getSettings().webAppMode || 'todo';
          response = `📱 <b>Mini App Mode</b>\n\nCurrent: ${currentMode}\n\nUsage:\n/app todo - Todo list\n/app vault - File vault`;
        }
        break;
      }

      // --- VAULT SECURITY ---
      case '/unlock': {
        const password = args.trim();
        if (!password) {
          response = '🔒 Usage: /unlock [password]';
          break;
        }
        const settings = db.getSettings();
        if (!settings.passwordHash) { 
           response = '❌ No password set on PC yet.'; break; 
        }
        
        const hash = crypto.pbkdf2Sync(password, settings.salt, 100000, 64, 'sha512').toString('hex');
        
        if (hash === settings.passwordHash) {
          sessionKey = deriveKey(password, settings.salt);
          if (mainWindow) {
            mainWindow.webContents.send('vault:remote-unlock');
            mainWindow.show();
          }
          response = '🔓 <b>Vault Unlocked Remotely!</b>';
        } else {
          response = '❌ <b>Access Denied</b>';
        }
        break;
      }

      case '/lock': {
        sessionKey = null;
        await cleanupTempFiles();
        if (mainWindow) {
          mainWindow.webContents.send('vault:remote-lock');
        }
        response = '🔒 <b>Vault Locked.</b>';
        break;
      }

      // --- VAULT NAVIGATION (ls / cd) ---
      case '/ls': {
        if (!sessionKey) { response = '🔒 Vault is Locked'; break; }

        // Root Level: Show Categories
        if (session.path === '/') {
          response = `📂 <b>Vault Root</b>\n\n` +
            `/cd images (🖼️)\n` +
            `/cd gifs (👾)\n` +    // <--- NEW GIF CATEGORY
            `/cd videos (🎬)\n` +
            `/cd documents (📄)\n` +
            `/cd other (📦)\n\n` +
            `<i>Current Path: /</i>`;
        } 
        // Category Level: Show Files
        else {
          const category = session.path.replace('/', '');
          const allFiles = db.getAllFiles();

          // 💡 IMPROVED FILTER LOGIC - Also filter out hidden files
          const files = allFiles.filter(f => {
            // Skip hidden files in bot listing
            if (f.hidden) return false;

            const mime = f.mimeType || '';
            if (category === 'gifs') return mime === 'image/gif'; // Strict GIF check
            if (category === 'images') return mime.startsWith('image/') && mime !== 'image/gif'; // Exclude GIFs
            if (category === 'videos') return mime.startsWith('video/');
            if (category === 'documents') return mime.startsWith('text/') || mime.includes('pdf');
            return !mime.startsWith('image/') && !mime.startsWith('video/') && !mime.includes('pdf');
          });

          if (files.length === 0) {
            response = `📂 <b>/${category}</b> is empty.`;
          } else {
            response = `📂 <b>/${category}</b> (${files.length})\n\n`;
            
            // Show last 15 files
            files.slice(0, 15).forEach(f => {
               // 💡 FIX: WRAP ID IN <code> TAGS FOR TAP-TO-COPY
               response += `📄 <b>${f.name}</b>\n` + 
                           `🆔 <code>${f.id}</code>\n` + 
                           `⬇️ /get ${f.id}\n\n`;
            });
            
            if (files.length > 15) response += `<i>...and ${files.length - 15} more</i>`;
            response += `\n\n🔙 /cd .. to go back`;
          }
        }
        break;
      }

      case '/cd': {
        const target = args.trim().toLowerCase();
        if (target === '..' || target === '/') {
          session.path = '/';
          response = '📂 Returned to Root. Type /ls';
        } else if (['images', 'videos', 'gifs', 'documents', 'other'].includes(target)) {
          session.path = '/' + target;
          response = `📂 Entered <b>/${target}</b>. Type /ls`;
        } else {
          response = '❌ Folder not found.\nTry: images, gifs, videos, documents, other';
        }
        break;
      }

      case '/get': {
        if (!sessionKey) { response = '🔒 Vault is Locked'; break; }
        const fileId = args.trim();
        if (!fileId) { response = '❌ Usage: /get [id]'; break; }

        const file = db.getFile(fileId);
        if (!file) { response = '❌ File not found.'; break; }

        await sendTelegramMessage(botToken, chatId, `⏳ Uploading <b>${file.name}</b>...`);
        try {
          const tempPath = await decryptVideoToTemp(fileId);
          await uploadFileToTelegram(botToken, chatId, tempPath, '');
          return; 
        } catch (e) {
          response = `❌ Error: ${e.message}`;
        }
        break;
      }

      // ... (Keep SFW commands: /tasks, /add, /done) ...
      // ... (Keep existing default handler) ...
      
      default:
         // Your existing default handler here...
         if (text.startsWith('/')) response = `❓ Unknown command. Try /help`;
         break;
    }

    if (response) await sendTelegramMessage(botToken, chatId, response);

  } catch (error) {
    console.error('Bot Error:', error);
    await sendTelegramMessage(botToken, chatId, `❌ System Error: ${error.message}`);
  }
}



// Start bot polling
function startBotPolling() {
  if (botPollingInterval) clearInterval(botPollingInterval);

  botPollingInterval = setInterval(async () => {
    try {
      const settings = db.getSettings();
      if (!settings.telegramBotToken || !settings.telegramChatId) {
        return;
      }

      const updates = await getTelegramUpdates(settings.telegramBotToken, lastUpdateId + 1);

      for (const update of updates) {
        lastUpdateId = update.update_id;

        if (update.message && update.message.chat) {
          // Only respond to configured chat ID for security
          if (String(update.message.chat.id) === String(settings.telegramChatId)) {
            await handleBotCommand(
              settings.telegramBotToken,
              settings.telegramChatId,
              update.message
            );
          }
        }
      }
    } catch (error) {
      // Silently ignore polling errors (network issues, etc.)
    }
  }, 3000); // Poll every 3 seconds
}

// Schedulers are now started in app.whenReady()

app.on('before-quit', async () => {
  app.isQuitting = true;
  if (notificationInterval) clearInterval(notificationInterval);
  if (botPollingInterval) clearInterval(botPollingInterval);

  // Disconnect ngrok tunnel
  if (ngrokUrl) {
    try {
      await ngrok.disconnect();
      await ngrok.kill();
      console.log('🔌 ngrok tunnel closed');
    } catch (e) {
      console.error('ngrok cleanup error:', e.message);
    }
  }
});

// --- ⬇️ NEW: WEB SERVER & NGROK SETUP ⬇️ ---

const express = require('express');
const cors = require('cors');
const multer = require('multer');
// --- ⬇️ UPDATED: WEB SERVER (main.js) ⬇️ ---

function startWebServer() {
  const server = express();
  const PORT = 3000;

  server.use(cors({
    exposedHeaders: ['Content-Range', 'Accept-Ranges', 'Content-Length']
  }));
  server.use(express.json());

  // Bypass ngrok browser warning for Telegram Mini Apps
  server.use((req, res, next) => {
    res.setHeader('ngrok-skip-browser-warning', 'true');
    next();
  });

  // Middleware: Auth Check
  const authMiddleware = (req, res, next) => {
    // 1. If PC is unlocked, allow local access (optional, but good for debugging)
    if (sessionKey) { next(); return; }

    // 2. Check Phone Password
    const authHeader = req.headers['x-vault-auth'];
    if (!authHeader) return res.status(401).json({ error: 'Locked' });

    const settings = db.getSettings();
    // Verify hash
    const sentHash = crypto.pbkdf2Sync(authHeader, settings.salt, 100000, 64, 'sha512').toString('hex');

    if (sentHash === settings.passwordHash) {
      // 💡 TEMPORARY SESSION KEY derivation for this request
      // This allows the phone to decrypt files even if the PC is locked screen-wise!
      req.tempSessionKey = deriveKey(authHeader, settings.salt);
      next();
    } else {
      return res.status(403).json({ error: 'Invalid Password' });
    }
  };

  // Configure multer for file uploads
  const upload = multer({
    dest: path.join(os.tmpdir(), 'vault-uploads'),
    limits: { fileSize: 500 * 1024 * 1024 } // 500MB limit
  });

  // File upload endpoint
  server.post('/api/upload', upload.single('file'), async (req, res) => {
    try {
      // Get the session key (from PC or derived from password)
      const keyToUse = sessionKey || req.tempSessionKey;

      // Check auth header for deriving key if needed
      if (!keyToUse) {
        const authHeader = req.headers['x-vault-auth'];
        if (!authHeader) {
          return res.status(401).json({ success: false, error: 'Not authenticated' });
        }
        const settings = db.getSettings();
        const sentHash = crypto.pbkdf2Sync(authHeader, settings.salt, 100000, 64, 'sha512').toString('hex');
        if (sentHash !== settings.passwordHash) {
          return res.status(403).json({ success: false, error: 'Invalid password' });
        }
        req.tempSessionKey = deriveKey(authHeader, settings.salt);
      }

      const effectiveKey = sessionKey || req.tempSessionKey;
      if (!effectiveKey) {
        return res.status(401).json({ success: false, error: 'Not authenticated' });
      }

      if (!req.file) {
        return res.status(400).json({ success: false, error: 'No file uploaded' });
      }

      const filePath = req.file.path;
      const fileName = req.file.originalname;
      const fileSize = req.file.size;
      const ext = path.extname(fileName).toLowerCase();

      const mimeTypes = {
        '.txt': 'text/plain', '.pdf': 'application/pdf',
        '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp',
        '.mp4': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo', '.mov': 'video/quicktime',
        '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.flac': 'audio/flac'
      };
      const mimeType = mimeTypes[ext] || 'application/octet-stream';

      // Generate thumbnail
      const thumbnail = await generateThumbnail(filePath, mimeType);

      // Prepare storage
      const fileId = crypto.randomUUID();
      const storagePath = path.join(VAULT_STORAGE_PATH, `${fileId}.enc`);

      // Streaming encryption
      const { cipher, iv } = getCipher(effectiveKey);
      const input = fs.createReadStream(filePath);
      const output = fs.createWriteStream(storagePath);

      await pipeline(input, cipher, output);

      const authTag = cipher.getAuthTag().toString('hex');
      const ivHex = iv.toString('hex');

      // Save metadata
      const fileRecord = {
        id: fileId,
        name: fileName,
        mimeType: mimeType,
        size: fileSize,
        thumbnail: thumbnail,
        createdAt: new Date().toISOString(),
        storagePath: JSON.stringify({
          path: `${fileId}.enc`,
          iv: ivHex,
          authTag: authTag
        })
      };

      db.createFile(fileRecord);

      // Clean up temp file
      await fs.remove(filePath);

      res.json({ success: true, file: fileRecord });

    } catch (error) {
      console.error('Upload error:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // --- API ENDPOINTS ---

  // 1. Auth
  server.post('/api/login', (req, res) => {
    const { password } = req.body;
    const settings = db.getSettings();
    if (!settings.passwordHash) return res.json({ success: true }); // First run
    
    const hash = crypto.pbkdf2Sync(password, settings.salt, 100000, 64, 'sha512').toString('hex');
    res.json({ success: hash === settings.passwordHash });
  });

  // 2. Get app mode (no auth required)
  server.get('/api/mode', (req, res) => {
    const settings = db.getSettings();
    res.json({ mode: settings.webAppMode || 'todo' });
  });

  // 3. Todos (Full CRUD) - No auth required for todo mode
  server.get('/api/todos', (req, res) => res.json(db.getAllTodos()));

  server.post('/api/todos', (req, res) => {
    const id = db.createTodo(req.body);
    res.json({ success: true, id });
  });

  server.put('/api/todos/:id', (req, res) => {
    db.updateTodo(req.params.id, req.body);
    res.json({ success: true });
  });

  server.delete('/api/todos/:id', (req, res) => {
    db.deleteTodo(req.params.id);
    res.json({ success: true });
  });

  // 4. Calendar Events (No auth required like todos)
  server.get('/api/events', (req, res) => {
    res.json(db.getEvents());
  });

  server.post('/api/events', (req, res) => {
    const id = db.createEvent(req.body);
    res.json({ success: true, id });
  });

  server.delete('/api/events/:id', (req, res) => {
    db.deleteEvent(req.params.id);
    res.json({ success: true });
  });

  // 3. Files
  server.get('/api/files', authMiddleware, (req, res) => {
    const showHidden = req.query.showHidden === 'true';
    const files = db.getFilesFiltered(showHidden);
    // Send lightweight metadata
    res.json({ success: true, files: files.map(f => ({
      id: f.id, name: f.name, mimeType: f.mimeType, size: f.size, createdAt: f.createdAt,
      thumbnail: f.thumbnail, hidden: !!f.hidden
    }))});
  });

  // Hidden files endpoints
  server.get('/api/hidden-count', authMiddleware, (req, res) => {
    res.json({ success: true, count: db.getHiddenFileCount() });
  });

  server.put('/api/file/:id/hidden', authMiddleware, (req, res) => {
    const fileId = req.params.id;
    const file = db.getFile(fileId);
    if (!file) return res.status(404).json({ success: false, error: 'Not found' });

    const newStatus = !file.hidden;
    db.updateFileHidden(fileId, newStatus);
    res.json({ success: true, hidden: newStatus });
  });

  server.post('/api/hidden-pin', authMiddleware, (req, res) => {
    const { pin } = req.body;
    const settings = db.getSettings();
    const hash = crypto.pbkdf2Sync(pin, settings.salt, 100000, 64, 'sha512').toString('hex');
    db.saveSetting('hiddenPinHash', hash);
    res.json({ success: true });
  });

  server.post('/api/hidden-pin/verify', authMiddleware, (req, res) => {
    const { pin } = req.body;
    const settings = db.getSettings();
    if (!settings.hiddenPinHash) {
      return res.json({ success: false, error: 'No PIN set', needsSetup: true });
    }
    const hash = crypto.pbkdf2Sync(pin, settings.salt, 100000, 64, 'sha512').toString('hex');
    res.json({ success: hash === settings.hiddenPinHash });
  });

  server.get('/api/hidden-pin/check', authMiddleware, (req, res) => {
    const settings = db.getSettings();
    res.json({ success: true, hasPin: !!settings.hiddenPinHash });
  });

  // 4. File Streaming (The Magic)
  server.get('/api/file/:id', authMiddleware, async (req, res) => {
    try {
      const fileId = req.params.id;
      // Use PC session OR Phone derived session
      const keyToUse = sessionKey || req.tempSessionKey;

      if (!keyToUse) return res.status(403).send("Vault Locked");

      // Decrypt file using the appropriate key (works even when PC is locked)
      const tempPath = await decryptVideoToTemp(fileId, keyToUse);
      const stat = fs.statSync(tempPath);
      const fileSize = stat.size;
      const range = req.headers.range;

      // Get mime type from database
      const file = db.getFile(fileId);
      const mimeType = file?.mimeType || 'application/octet-stream';

      if (range) {
        const parts = range.replace(/bytes=/, "").split("-");
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        const chunksize = (end - start) + 1;
        const fileStream = fs.createReadStream(tempPath, { start, end });
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunksize,
          'Content-Type': mimeType,
        });
        fileStream.pipe(res);
      } else {
        res.writeHead(200, {
          'Content-Length': fileSize,
          'Content-Type': mimeType,
          'Accept-Ranges': 'bytes'
        });
        fs.createReadStream(tempPath).pipe(res);
      }
    } catch (e) {
      res.status(500).send(e.message);
    }
  });

  // 5. File Delete
  server.delete('/api/file/:id', authMiddleware, async (req, res) => {
    try {
      const fileId = req.params.id;
      const keyToUse = sessionKey || req.tempSessionKey;

      if (!keyToUse) return res.status(403).json({ success: false, error: 'Vault Locked' });

      const file = db.getFile(fileId);
      if (file) {
        try {
          const cryptoMeta = JSON.parse(file.storagePath);
          await fs.remove(path.join(VAULT_STORAGE_PATH, cryptoMeta.path));
        } catch (err) {
          console.warn("File missing from disk:", err.message);
        }
        db.deleteFile(fileId);
      }

      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Serve Static Assets
  server.use(express.static(path.join(__dirname, '../dist')));
// 💡 FIX: Use Regex /.*/ instead of string '*' to prevent path-to-regexp errors
  server.get(/.*/, (req, res) => res.sendFile(path.join(__dirname, '../dist/index.html')));

  server.listen(PORT, async () => {
    console.log(`📱 Phone Bridge running on port ${PORT}`);

    // Get ngrok tunnel URL (ngrok should already be running via startup script)
    try {
      // Get tunnel URL from ngrok API
      const http = require('http');
      const tunnelData = await new Promise((resolve, reject) => {
        http.get('http://127.0.0.1:4040/api/tunnels', (res) => {
          let data = '';
          res.on('data', chunk => data += chunk);
          res.on('end', () => {
            try {
              resolve(JSON.parse(data));
            } catch (e) {
              reject(e);
            }
          });
        }).on('error', reject);
      });

      if (tunnelData.tunnels && tunnelData.tunnels.length > 0) {
        ngrokUrl = tunnelData.tunnels[0].public_url;
        console.log(`🌐 ngrok tunnel detected: ${ngrokUrl}`);

        // Save ngrok URL to database for reference
        db.saveSetting('ngrokUrl', ngrokUrl);
        db.saveSetting('ngrokStartTime', new Date().toISOString());

        // Send Telegram notification with ngrok URL
        const settings = db.getSettings();
        if (settings.telegramBotToken && settings.telegramChatId) {
          const message = `🚀 <b>FocusVault Online</b>\n\n` +
            `📱 Mini App URL:\n<code>${ngrokUrl}</code>\n\n` +
            `⏰ Started: ${new Date().toLocaleString()}\n\n` +
            `<i>Use this URL to configure your Telegram Mini App</i>`;

          await sendTelegramMessage(settings.telegramBotToken, settings.telegramChatId, message);
        }
      } else {
        console.log('⚠️ No ngrok tunnel found - run ngrok separately');
      }
    } catch (error) {
      console.log('⚠️ ngrok not running:', error.message);

      // Notify via Telegram about the failure
      const settings = db.getSettings();
      if (settings.telegramBotToken && settings.telegramChatId) {
        await sendTelegramMessage(
          settings.telegramBotToken,
          settings.telegramChatId,
          `❌ <b>ngrok Failed</b>\n\n${error.message}\n\nLocal server still running on port ${PORT}`
        );
      }
    }
  });
}

// Web server is now started in app.whenReady()
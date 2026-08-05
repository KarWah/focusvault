import React, { useState, useEffect, useMemo, useRef } from 'react';
import FileBrowser from './FileBrowser';
import FileViewer from './FileViewer';
import ThemeCustomizer from './ThemeCustomizer';
import DraggableSticker from './DraggableSticker';
import CustomFilePicker from './CustomFilePicker';
import HiddenPinModal from './HiddenPinModal';
import './FileVault.css';

// --- SVG ICONS ---
const EyeIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
    <circle cx="12" cy="12" r="3"></circle>
  </svg>
);

const EyeOffIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>
    <line x1="1" y1="1" x2="23" y2="23"></line>
  </svg>
);

const LockIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
    <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
  </svg>
);

const IS_WEB = typeof window !== 'undefined' && !navigator.userAgent.includes('Electron');

const FileVault = ({ onLogout }) => {
  const [files, setFiles] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [viewMode, setViewMode] = useState('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [showFilePicker, setShowFilePicker] = useState(false);
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);

  const fileInputRef = useRef(null);

  const [activeCategory, setActiveCategory] = useState('all');
  const [sortBy, setSortBy] = useState('date-desc');

  const [showHidden, setShowHidden] = useState(false);
  const [hiddenUnlocked, setHiddenUnlocked] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinModalMode, setPinModalMode] = useState('verify'); 
  const [hiddenCount, setHiddenCount] = useState(0);

  const [showThemeCustomizer, setShowThemeCustomizer] = useState(false);
  const [theme, setTheme] = useState({
    colors: {
      primary: '#7c3aed',
      secondary: '#4f46e5',
      accent: '#ec4899',
      background: '#1a1b26',
      surface: '#24283b',
      text: '#c0caf5'
    },
    backgroundImage: null,
    backgroundSize: 'cover',
    backgroundPosition: 'center center'
  });
  const [stickers, setStickers] = useState([]);

  // Handle resize to disable stickers on mobile
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const loadFiles = async () => {
    try {
      const result = await window.api.vault.getFiles(showHidden && hiddenUnlocked);
      if (result.success) {
        setFiles(result.files);
      }
      const countResult = await window.api.vault.getHiddenCount();
      if (countResult.success) {
        setHiddenCount(countResult.count);
      }
      setLoading(false);
    } catch (error) {
      console.error('Failed to load files:', error);
      setLoading(false);
    }
  };

  const loadTheme = async () => {
    try {
      const result = await window.api.vault.getTheme();
      if (result.success) {
        setTheme(result.theme);
        setStickers(result.stickers || []);
      }
    } catch (error) {
      console.error('Failed to load theme:', error);
    }
  };

  useEffect(() => {
    // Initial Load
    loadFiles();
    loadTheme();
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--vault-primary', theme.colors.primary);
    root.style.setProperty('--vault-secondary', theme.colors.secondary);
    root.style.setProperty('--vault-accent', theme.colors.accent);
    root.style.setProperty('--vault-background', theme.colors.background);
    root.style.setProperty('--vault-surface', theme.colors.surface);
    root.style.setProperty('--vault-text', theme.colors.text);
  }, [theme.colors]);

  const handleSaveTheme = async (newTheme) => {
    setTheme(newTheme);
    await window.api.vault.saveTheme(newTheme);
  };

  const handleAddSticker = async (imageData) => {
    const result = await window.api.vault.createSticker({ imageData });
    if (result.success) {
      setStickers(prev => [...prev, result.sticker]);
    }
  };

  const handleUpdateSticker = async (id, updates) => {
    setStickers(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
    await window.api.vault.updateSticker(id, updates);
  };

  const handleDeleteSticker = async (id) => {
    setStickers(prev => prev.filter(s => s.id !== id));
    await window.api.vault.deleteSticker(id);
  };

  const handleToggleHiddenView = async () => {
    if (showHidden) {
      setShowHidden(false);
      setHiddenUnlocked(false);
    } else {
      const hasPin = await window.api.vault.hasHiddenPin();
      if (hasPin.success && hasPin.hasPin) {
        setPinModalMode('verify');
        setShowPinModal(true);
      } else {
        setPinModalMode('setup');
        setShowPinModal(true);
      }
    }
  };

  const handlePinSuccess = () => {
    setHiddenUnlocked(true);
    setShowHidden(true);
    setShowPinModal(false);
  };

  const handleToggleFileHidden = async (fileId) => {
    // Optimistic UI update to prevent lag
    setFiles(prev => prev.map(f => f.id === fileId ? {...f, hidden: !f.hidden} : f));
    
    const result = await window.api.vault.toggleHidden(fileId);
    if (result.success) {
      setHiddenCount(prev => result.hidden ? prev + 1 : prev - 1);
      // Background reload to sync state
      loadFiles();
    }
  };

  // OPTIMIZATION: Force loading state when switching hidden views
  useEffect(() => {
    setLoading(true); // Clear UI immediately
    loadFiles();
  }, [showHidden, hiddenUnlocked]);

  const getFileCategory = (file) => {
    const mime = (file.mimeType || '').toLowerCase();
    const ext = (file.name.split('.').pop() || '').toLowerCase();

    if (mime.includes('gif') || ext === 'gif') return 'gifs';
    if (mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return 'images';
    if (mime.startsWith('video/') || ['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext)) return 'videos';
    if (mime.startsWith('text/') || mime.includes('pdf') || ['txt', 'md'].includes(ext)) return 'notes';
    return 'other';
  };

  const filteredFiles = useMemo(() => {
    let filtered = files;

    if (!showHidden || !hiddenUnlocked) {
      filtered = filtered.filter(f => !f.hidden);
    }

    if (searchQuery) {
      filtered = filtered.filter(f => 
        f.name.toLowerCase().includes(searchQuery.toLowerCase())
      );
    }

    if (activeCategory !== 'all') {
      filtered = filtered.filter(f => getFileCategory(f) === activeCategory);
    }

    return filtered.sort((a, b) => {
      switch (sortBy) {
        case 'name-asc': return a.name.localeCompare(b.name);
        case 'date-asc': return new Date(a.createdAt) - new Date(b.createdAt);
        case 'date-desc': return new Date(b.createdAt) - new Date(a.createdAt);
        case 'size-desc': return b.size - a.size;
        default: return 0;
      }
    });
  }, [files, searchQuery, activeCategory, sortBy, showHidden, hiddenUnlocked]);

  const handleSelectFile = async (file) => {
    try {
      const mime = (file.mimeType || '').toLowerCase();
      if (mime.startsWith('video/')) {
        const result = await window.api.vault.getVideoStreamUrl(file.id);
        if (result.success) {
          setSelectedFile({ ...file, streamUrl: result.url });
        } else {
          // Fallback to loading data if stream fails
          const fileData = await window.api.vault.getFile(file.id);
          if(fileData.success) setSelectedFile({...file, data: fileData.file.data});
        }
        return;
      }
      const result = await window.api.vault.getFile(file.id);
      if (result.success) {
        setSelectedFile({
          ...file,
          data: result.file.data,
          isBlobUrl: result.file.isBlobUrl || false
        });
      }
    } catch (error) {
      alert('Error loading file: ' + error.message);
    }
  };

  const handleImportFile = () => {
    if (IS_WEB) {
      fileInputRef.current?.click();
    } else {
      setShowFilePicker(true);
    }
  };

  const handleWebFileSelect = async (e) => {
    const selectedFiles = e.target.files;
    if (!selectedFiles || selectedFiles.length === 0) return;

    setImporting(true);
    try {
      for (const file of selectedFiles) {
        const result = await window.api.vault.importFile(file);
        if (!result.success) alert(`Failed to import ${file.name}: ${result.error}`);
      }
      await loadFiles();
    } catch (error) {
      console.error('Import error:', error);
    }
    setImporting(false);
    e.target.value = '';
  };

  const handleFilePickerSelect = async (filePaths) => {
    setShowFilePicker(false);
    setImporting(true);
    try {
      for (const filePath of filePaths) {
        await window.api.vault.importFileFromPath(filePath);
      }
      await loadFiles();
    } catch (error) {
      console.error('Import error:', error);
    }
    setImporting(false);
  };

  const handleDeleteFile = async (fileId) => {
    if (confirm('Permanently delete this file?')) {
      await window.api.vault.deleteFile(fileId);
      if (selectedFile?.id === fileId) setSelectedFile(null);
      setFiles(prev => prev.filter(f => f.id !== fileId));
    }
  };

  const getCount = (cat) => files.filter(f => getFileCategory(f) === cat).length;
  
  const formatFileSize = (bytes) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  return (
    <div
      className="file-vault-container"
      style={{
        backgroundImage: theme.backgroundImage ? `url(${theme.backgroundImage})` : 'none',
        backgroundSize: theme.backgroundSize || 'cover',
        backgroundPosition: theme.backgroundPosition || 'center center',
        backgroundAttachment: 'fixed',
        backgroundRepeat: 'no-repeat'
      }}
    >
      {/* OPTIMIZATION: Do not render stickers layer on Mobile */}
      {!isMobile && (
        <div className="stickers-layer">
          {stickers.map(sticker => (
            <DraggableSticker
              key={sticker.id}
              sticker={sticker}
              onUpdate={handleUpdateSticker}
              onDelete={handleDeleteSticker}
            />
          ))}
        </div>
      )}

      <aside className="vault-sidebar">
        <div className="vault-brand"><h2>Vault</h2></div>
        <nav className="vault-nav">
          <button className={`nav-item ${activeCategory === 'all' ? 'active' : ''}`} onClick={() => setActiveCategory('all')}>
            <span className="nav-icon">🗂️</span> All Files <span className="nav-count">{files.length}</span>
          </button>
          <div className="nav-divider">Media</div>
          <button className={`nav-item ${activeCategory === 'images' ? 'active' : ''}`} onClick={() => setActiveCategory('images')}>
            <span className="nav-icon">🖼️</span> Images <span className="nav-count">{getCount('images')}</span>
          </button>
          <button className={`nav-item ${activeCategory === 'gifs' ? 'active' : ''}`} onClick={() => setActiveCategory('gifs')}>
            <span className="nav-icon">👾</span> GIFs <span className="nav-count">{getCount('gifs')}</span>
          </button>
          <button className={`nav-item ${activeCategory === 'videos' ? 'active' : ''}`} onClick={() => setActiveCategory('videos')}>
            <span className="nav-icon">🎬</span> Videos <span className="nav-count">{getCount('videos')}</span>
          </button>
          <div className="nav-divider">Docs</div>
          <button className={`nav-item ${activeCategory === 'notes' ? 'active' : ''}`} onClick={() => setActiveCategory('notes')}>
            <span className="nav-icon">📝</span> Notes <span className="nav-count">{getCount('notes')}</span>
          </button>
        </nav>
        <div className="vault-sidebar-footer">
           <button onClick={() => setShowThemeCustomizer(true)} className="reskin-btn">🎨 Reskin</button>
           <button onClick={onLogout} className="lock-btn">🔒 Lock Vault</button>
        </div>
      </aside>

      <main className="vault-main">
        <header className="vault-toolbar">
          <div className="search-bar">
             <input type="text" placeholder="Search files..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
          </div>
          <div className="toolbar-actions">
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="sort-select">
              <option value="date-desc">📅 Newest First</option>
              <option value="size-desc">💾 Size (Largest)</option>
            </select>
            <div className="view-toggle">
              <button className={viewMode === 'grid' ? 'active' : ''} onClick={() => setViewMode('grid')}>⊞</button>
              <button className={viewMode === 'list' ? 'active' : ''} onClick={() => setViewMode('list')}>☰</button>
            </div>
            
            <button
              onClick={handleToggleHiddenView}
              className={`hidden-toggle ${showHidden ? 'active' : ''}`}
              title={showHidden ? 'Hide private files' : 'Show private files'}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              {showHidden ? <EyeIcon /> : <EyeOffIcon />}
              {hiddenCount > 0 && <span className="hidden-badge">{hiddenCount}</span>}
            </button>

            <button onClick={handleImportFile} className="action-btn import" disabled={importing}>
              {importing ? 'Processing...' : '+ Import'}
            </button>
          </div>
        </header>

        <div className="vault-content-area">
          {loading ? (
            <div className="loading-state">Loading Vault...</div>
          ) : (
            <FileBrowser
              files={filteredFiles}
              allFiles={files}
              viewMode={viewMode}
              onSelectFile={handleSelectFile}
              onDeleteFile={handleDeleteFile}
              onToggleHidden={handleToggleFileHidden}
              formatFileSize={formatFileSize}
              showHidden={showHidden && hiddenUnlocked}
            />
          )}
        </div>
      </main>

      {selectedFile && (
        <FileViewer file={selectedFile} onClose={() => setSelectedFile(null)} />
      )}
      {showThemeCustomizer && (
        <ThemeCustomizer
          theme={theme}
          stickers={stickers}
          onSave={handleSaveTheme}
          onClose={() => setShowThemeCustomizer(false)}
          onStickerAdd={handleAddSticker}
          onStickerDelete={handleDeleteSticker}
        />
      )}
      {showFilePicker && (
        <CustomFilePicker
          onSelect={handleFilePickerSelect}
          onClose={() => setShowFilePicker(false)}
          filter="media"
        />
      )}
      {showPinModal && (
        <HiddenPinModal
          mode={pinModalMode}
          onSuccess={handlePinSuccess}
          onClose={() => setShowPinModal(false)}
        />
      )}

      <input
        type="file"
        ref={fileInputRef}
        onChange={handleWebFileSelect}
        style={{ display: 'none' }}
        multiple
        accept="image/*,video/*,audio/*,.pdf,.txt"
      />

      <nav className="vault-mobile-nav">
        <button className={activeCategory === 'all' ? 'active' : ''} onClick={() => setActiveCategory('all')}>
          <span>🗂️</span><span>All</span>
        </button>
        <button className={activeCategory === 'images' ? 'active' : ''} onClick={() => setActiveCategory('images')}>
          <span>🖼️</span><span>Pics</span>
        </button>
        <button className={activeCategory === 'videos' ? 'active' : ''} onClick={() => setActiveCategory('videos')}>
          <span>🎬</span><span>Vids</span>
        </button>
        
        <button className={showHidden ? 'active' : ''} onClick={handleToggleHiddenView}>
          <span style={{ position: 'relative', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
             {showHidden ? <EyeIcon /> : <EyeOffIcon />}
             {hiddenCount > 0 && <span className="mobile-hidden-badge">{hiddenCount}</span>}
          </span>
          <span>Private</span>
        </button>

        <button onClick={onLogout}>
          <span><LockIcon /></span>
          <span>Lock</span>
        </button>
      </nav>
    </div>
  );
};

export default FileVault;
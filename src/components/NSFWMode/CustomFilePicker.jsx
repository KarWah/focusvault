import React, { useState, useEffect } from 'react';
import './CustomFilePicker.css';

const CustomFilePicker = ({ onSelect, onClose, filter = 'all' }) => {
  const [currentPath, setCurrentPath] = useState('');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [thumbnails, setThumbnails] = useState({});
  
  // 💡 CHANGE 1: Use an array for multiple files
  const [selectedFiles, setSelectedFiles] = useState([]); 
  
  const [paths, setPaths] = useState({});
  const [error, setError] = useState('');

  // Load common paths on mount
  useEffect(() => {
    const init = async () => {
      const commonPaths = await window.api.filePicker.getPaths();
      setPaths(commonPaths);
      setCurrentPath(commonPaths.home);
    };
    init();
  }, []);

  // Load directory contents when path changes
  useEffect(() => {
    if (!currentPath) return;

    const loadDirectory = async () => {
      setLoading(true);
      setError('');
      // Clear selection when changing folders
      setSelectedFiles([]); 
      setThumbnails({});

      const result = await window.api.filePicker.readDirectory(currentPath);

      if (result.success) {
        let filteredItems = result.items;

        // Apply filter
        if (filter === 'images') {
          filteredItems = result.items.filter(item =>
            item.isDirectory || item.mimeType.startsWith('image/')
          );
        } else if (filter === 'videos') {
          filteredItems = result.items.filter(item =>
            item.isDirectory || item.mimeType.startsWith('video/')
          );
        } else if (filter === 'media') {
          filteredItems = result.items.filter(item =>
            item.isDirectory ||
            item.mimeType.startsWith('image/') ||
            item.mimeType.startsWith('video/')
          );
        }

        setItems(filteredItems);

        // Load thumbnails for visible media files
        filteredItems.forEach(item => {
          if (!item.isDirectory && (item.mimeType.startsWith('image/') || item.mimeType.startsWith('video/'))) {
            loadThumbnail(item.path);
          }
        });
      } else {
        setError(result.error || 'Failed to load directory');
        setItems([]);
      }

      setLoading(false);
    };

    loadDirectory();
  }, [currentPath, filter]);

  const loadThumbnail = async (filePath) => {
    const result = await window.api.filePicker.getThumbnail(filePath);
    if (result.success) {
      setThumbnails(prev => ({ ...prev, [filePath]: result.thumbnail }));
    }
  };

  // 💡 CHANGE 2: Fixed logic placement and added 'e' (event) argument
  const handleItemClick = (e, item) => {
    // If it's a directory, we just navigate, no selection logic needed
    if (item.isDirectory) {
      setCurrentPath(item.path);
      return;
    }

    // Multi-select Logic
    if (e.ctrlKey || e.metaKey) {
      // Toggle selection
      setSelectedFiles(prev => {
        const exists = prev.find(f => f.path === item.path);
        if (exists) return prev.filter(f => f.path !== item.path);
        return [...prev, item];
      });
    } else if (e.shiftKey && selectedFiles.length > 0) {
      // Simple append for shift click
      // (To avoid duplicates, we filter first or use Set, but this is simple enough)
      setSelectedFiles(prev => {
         const exists = prev.find(f => f.path === item.path);
         if (exists) return prev;
         return [...prev, item];
      });
    } else {
      // Single click replaces selection
      setSelectedFiles([item]);
    }
  };

  const handleItemDoubleClick = (item) => {
    if (item.isDirectory) {
      setCurrentPath(item.path);
    } else {
      // Immediate select of single file
      onSelect([item.path]);
    }
  };

  const handleSelect = () => {
    // 💡 CHANGE 3: Pass the array of paths
    if (selectedFiles.length > 0) {
      onSelect(selectedFiles.map(f => f.path));
    }
  };

  const handleGoUp = () => {
    const parentPath = currentPath.split('/').slice(0, -1).join('/') || '/';
    setCurrentPath(parentPath);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Backspace') {
      handleGoUp();
    } else if (e.key === 'Enter' && selectedFiles.length > 0) {
      handleSelect();
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  const formatFileSize = (bytes) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const getFileIcon = (item) => {
    if (item.isDirectory) {
      return (
        <svg width="48" height="48" viewBox="0 0 24 24" fill="#8b8bb8">
          <path d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/>
        </svg>
      );
    }
    if (item.mimeType.startsWith('image/')) {
      return (
        <svg width="48" height="48" viewBox="0 0 24 24" fill="#6366f1">
          <path d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z"/>
        </svg>
      );
    }
    if (item.mimeType.startsWith('video/')) {
      return (
        <svg width="48" height="48" viewBox="0 0 24 24" fill="#a78bfa">
          <path d="M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z"/>
        </svg>
      );
    }
    return (
      <svg width="48" height="48" viewBox="0 0 24 24" fill="#6b7280">
        <path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/>
      </svg>
    );
  };

  const pathParts = currentPath.split('/').filter(Boolean);

  return (
    <div className="file-picker-overlay" onClick={onClose} onKeyDown={handleKeyDown} tabIndex={0}>
      <div className="file-picker-modal" onClick={e => e.stopPropagation()}>
        <div className="picker-header">
          <h2>Select File</h2>
          <button onClick={onClose} className="picker-close-btn">&times;</button>
        </div>

        <div className="picker-body">
          <div className="picker-sidebar">
            <button className={`sidebar-item ${paths.home && currentPath === paths.home ? 'active' : ''}`} onClick={() => paths.home && setCurrentPath(paths.home)} disabled={!paths.home}>🏠 Home</button>
            <button className={`sidebar-item ${paths.pictures && currentPath === paths.pictures ? 'active' : ''}`} onClick={() => paths.pictures && setCurrentPath(paths.pictures)} disabled={!paths.pictures}>🖼️ Pictures</button>
            <button className={`sidebar-item ${paths.videos && currentPath === paths.videos ? 'active' : ''}`} onClick={() => paths.videos && setCurrentPath(paths.videos)} disabled={!paths.videos}>🎬 Videos</button>
            <button className={`sidebar-item ${paths.downloads && currentPath === paths.downloads ? 'active' : ''}`} onClick={() => paths.downloads && setCurrentPath(paths.downloads)} disabled={!paths.downloads}>📥 Downloads</button>
            <button className={`sidebar-item ${paths.documents && currentPath === paths.documents ? 'active' : ''}`} onClick={() => paths.documents && setCurrentPath(paths.documents)} disabled={!paths.documents}>📄 Documents</button>
          </div>

          <div className="picker-main">
            <div className="picker-breadcrumb">
              <button onClick={() => setCurrentPath('/')} className="breadcrumb-item">/</button>
              {pathParts.map((part, index) => (
                <React.Fragment key={index}>
                  <span className="breadcrumb-separator">/</span>
                  <button onClick={() => setCurrentPath('/' + pathParts.slice(0, index + 1).join('/'))} className="breadcrumb-item">{part}</button>
                </React.Fragment>
              ))}
            </div>

            <div className="picker-grid">
              {loading ? (
                <div className="picker-loading">Loading...</div>
              ) : error ? (
                <div className="picker-error">{error}</div>
              ) : items.length === 0 ? (
                <div className="picker-empty">No files found</div>
              ) : (
                items.map(item => {
                  // 💡 CHANGE 4: Render loop logic
                  const isSelected = selectedFiles.some(f => f.path === item.path);

                  return (
                    <div
                      key={item.path}
                      className={`picker-item ${isSelected ? 'selected' : ''}`}
                      onClick={(e) => handleItemClick(e, item)}
                      onDoubleClick={() => handleItemDoubleClick(item)}
                    >
                      <div className="picker-item-preview">
                        {thumbnails[item.path] ? (
                          <img src={thumbnails[item.path]} alt={item.name} />
                        ) : (
                          <span className="picker-item-icon">{getFileIcon(item)}</span>
                        )}
                        {item.mimeType.startsWith('video/') && !item.isDirectory && (
                          <span className="video-badge">▶</span>
                        )}
                      </div>
                      <div className="picker-item-info">
                        <span className="picker-item-name" title={item.name}>
                          {item.name}
                        </span>
                        {!item.isDirectory && (
                          <span className="picker-item-size">{formatFileSize(item.size)}</span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div className="picker-footer">
          <div className="picker-selected">
            {selectedFiles.length === 0 
              ? 'No file selected' 
              : `${selectedFiles.length} file${selectedFiles.length > 1 ? 's' : ''} selected`}
          </div>
          <div className="picker-actions">
            <button onClick={onClose} className="picker-btn cancel">Cancel</button>
            <button
              onClick={handleSelect}
              className="picker-btn select"
              disabled={selectedFiles.length === 0}
            >
              Select {selectedFiles.length > 0 ? `(${selectedFiles.length})` : ''}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CustomFilePicker;
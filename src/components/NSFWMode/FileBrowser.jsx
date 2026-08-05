import React, { memo } from 'react';
import { format } from 'date-fns';
import './FileBrowser.css';

// Optimized Card Component
const FileCard = memo(({ file, viewMode, onSelectFile, onDeleteFile, onToggleHidden, formatFileSize, showHidden }) => {
  
  // 1. Identify Type
  const mime = (file.mimeType || '').toLowerCase();
  const isImage = mime.startsWith('image/');
  const isVideo = mime.startsWith('video/');
  const isGif = mime.includes('gif');
  const isVisual = isImage || isVideo || isGif;

  // 2. Icon Helper
  const getFileIcon = () => {
    if (isImage) return '🖼️';
    if (isVideo) return '🎬';
    if (mime.startsWith('audio/')) return '🎵';
    if (mime.includes('pdf')) return '📕';
    return '📄';
  };

  const getBadgeColor = () => {
    if (isImage) return 'var(--info-color)';
    if (isVideo) return 'var(--accent-color)';
    return 'var(--secondary-color)';
  };

  // 3. Resolve Thumbnail Source
  const getThumbSrc = () => {
    if (file.thumbnail) return file.thumbnail;
    
    if (file.data && (isImage || isGif)) {
       const raw = file.data.trim();
       return raw.startsWith('data:') ? raw : `data:${file.mimeType};base64,${raw}`;
    }
    return null;
  };

  const thumbSrc = getThumbSrc();
  const showVisual = !!thumbSrc;

  return (
    <div className="file-item" onClick={() => onSelectFile(file)}>
      <div className="file-preview">
        
        {showVisual && (
          <div className="media-thumb-wrapper">
            <img src={thumbSrc} alt={file.name} className="grid-thumbnail" loading="lazy" />
            {isVideo && (
              <div className="video-overlay">
                <span className="play-icon">▶</span>
              </div>
            )}
          </div>
        )}
        
        {!showVisual && (
          <span className="file-icon">{getFileIcon()}</span>
        )}

        {viewMode === 'grid' && (
          <span className="file-type-badge" style={{ backgroundColor: getBadgeColor() }}>
            {(file.mimeType || 'FILE').split('/')[1]?.toUpperCase()}
          </span>
        )}

        {/* Only show lock if file IS hidden AND we are in hidden mode */}
        {!!file.hidden && showHidden && (
          <span className="hidden-indicator" title="Hidden file">🔒</span>
        )}
      </div>

      <div className="file-info">
        <h4 className="file-name" title={file.name}>{file.name}</h4>
        <div className="file-meta">
          <span className="file-size">{formatFileSize(file.size)}</span>
          <span className="file-date">
            {file.createdAt ? format(new Date(file.createdAt), 'MMM dd') : '-'}
          </span>
        </div>
      </div>

      <div className="file-actions">
        <button onClick={(e) => { e.stopPropagation(); onSelectFile(file); }} className="file-view-btn">Open</button>
        <button
          onClick={(e) => { e.stopPropagation(); onToggleHidden(file.id); }}
          className={`file-hide-btn ${file.hidden ? 'is-hidden' : ''}`}
          title={file.hidden ? 'Unhide file' : 'Hide file'}
        >
          {file.hidden ? 'Unhide' : 'Hide'}
        </button>
        <button onClick={(e) => { e.stopPropagation(); onDeleteFile(file.id); }} className="file-delete-btn">Delete</button>
      </div>
    </div>
  );
}, (prev, next) => {
  // CUSTOM COMPARATOR: PREVENT UNNECESSARY RE-RENDERS
  
  // 1. If view mode changed, everything must re-render
  if (prev.viewMode !== next.viewMode) return false;

  // 2. If file object reference changed, re-render (data update)
  if (prev.file !== next.file) return false;

  // 3. SMART CHECK: "showHidden" Toggle
  // If only showHidden changed...
  if (prev.showHidden !== next.showHidden) {
     // If this file is NOT hidden, the toggle doesn't affect its appearance.
     // So we return TRUE (skip render)
     if (!next.file.hidden) return true;
     
     // If file IS hidden, we must re-render to show/hide the lock icon
     return false;
  }

  return true; // Props are equal
});

const FileBrowser = ({ files, allFiles, viewMode, onSelectFile, onDeleteFile, onToggleHidden, formatFileSize, showHidden }) => {
  if (files.length === 0) {
    return (
      <div className="empty-vault">
        <div className="empty-vault-content">
          <span className="empty-vault-icon">🗃️</span>
          <p>{allFiles.length === 0 ? 'Vault is empty' : 'No files found'}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`file-browser ${viewMode}-view`}>
      {files.map((file) => (
        <FileCard
          key={file.id}
          file={file}
          viewMode={viewMode}
          onSelectFile={onSelectFile}
          onDeleteFile={onDeleteFile}
          onToggleHidden={onToggleHidden}
          formatFileSize={formatFileSize}
          showHidden={showHidden}
        />
      ))}
    </div>
  );
};

export default FileBrowser;
import React, { useState, useEffect } from 'react';
import './FileViewer.css';

const FileViewer = ({ file, onClose }) => {
  const [src, setSrc] = useState('');
  const [textContent, setTextContent] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const thumbSrc = file.thumbnail || null;

  // Helper: Convert Base64 to Blob for Mobile Video Support
  const base64ToBlobUrl = (base64Data, contentType) => {
    try {
      // Check if it already has the data: prefix, strip it if so
      const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
      
      const byteCharacters = atob(cleanBase64);
      const byteArrays = [];
      const sliceSize = 512;

      for (let offset = 0; offset < byteCharacters.length; offset += sliceSize) {
        const slice = byteCharacters.slice(offset, offset + sliceSize);
        const byteNumbers = new Array(slice.length);
        for (let i = 0; i < slice.length; i++) {
          byteNumbers[i] = slice.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        byteArrays.push(byteArray);
      }

      const blob = new Blob(byteArrays, { type: contentType });
      return URL.createObjectURL(blob);
    } catch (e) {
      console.error("Blob conversion failed", e);
      return null;
    }
  };

  useEffect(() => {
    const loadContent = () => {
      if (!file.data && !file.streamUrl) return;

      setLoading(false);

      let mime = file.mimeType || 'application/octet-stream';
      const ext = file.name.split('.').pop().toLowerCase();

      if (mime === 'application/octet-stream') {
         if (['jpg', 'jpeg'].includes(ext)) mime = 'image/jpeg';
         else if (['png'].includes(ext)) mime = 'image/png';
         else if (['gif'].includes(ext)) mime = 'image/gif';
         else if (['mp4'].includes(ext)) mime = 'video/mp4';
      }

      // 1. Stream URL (Server Side) - Best Performance
      if (file.streamUrl) {
        setSrc(file.streamUrl);
        return;
      }

      let finalData = file.data;

      // 2. Blob URL (Already processed)
      if (file.isBlobUrl) {
        setSrc(finalData);
        return;
      }

      if (typeof finalData === 'string') {
        finalData = finalData.trim().replace(/[\r\n]/g, '');
      }

      // 3. VIDEO FIX: Convert Base64 to Blob URL for Mobile
      if (mime.startsWith('video/')) {
        const blobUrl = base64ToBlobUrl(finalData, mime);
        if (blobUrl) {
          setSrc(blobUrl);
          return;
        }
        // Fallback to standard data URI if blob fails (rare)
      }

      // 4. Standard Data URI (Images/PDF)
      const hasPrefix = finalData.startsWith('data:');
      const dataUri = hasPrefix ? finalData : `data:${mime};base64,${finalData}`;
      setSrc(dataUri);

      // Decode Text if needed
      if (mime.startsWith('text/') || ['txt', 'md', 'json'].includes(ext)) {
        try {
          const base64 = hasPrefix ? finalData.split(',')[1] : finalData;
          const decoded = new TextDecoder('utf-8').decode(
            Uint8Array.from(atob(base64), c => c.charCodeAt(0))
          );
          setTextContent(decoded);
        } catch (e) {
          setTextContent("Error decoding text.");
        }
      }
    };

    const timer = setTimeout(loadContent, 10);

    return () => {
      clearTimeout(timer);
      // Cleanup created object URLs to prevent memory leaks
      if (src && src.startsWith('blob:')) {
        URL.revokeObjectURL(src);
      }
    };
  }, [file]);

  const renderMedia = () => {
    if (error) return <div className="viewer-error">{error}</div>;
    const mime = (file.mimeType || '').toLowerCase();
    
    // --- IMAGE ---
    if (mime.startsWith('image/')) {
      const currentSrc = src || thumbSrc;
      const isBlurry = !src && thumbSrc;

      return (
        <div className="viewer-image-container">
          {currentSrc ? (
            <img 
              src={currentSrc} 
              alt={file.name} 
              className="viewer-image"
              style={{ 
                filter: isBlurry ? 'blur(10px)' : 'none', 
                transition: 'filter 0.3s ease' 
              }}
            />
          ) : (
            <div className="viewer-loading">Decrypting HD Image...</div>
          )}
        </div>
      );
    }

    // --- VIDEO ---
    if (mime.startsWith('video/')) {
      if (!src && !thumbSrc) return <div className="viewer-loading">Preparing Video...</div>;

      return (
        <div className="viewer-video-container">
          <video
            key={src} // Key forces re-render when source changes (crucial for mobile)
            src={src}
            controls
            autoPlay
            playsInline
            webkit-playsinline="true" // iOS Safari support
            preload="metadata"
            className="viewer-video"
            poster={thumbSrc || undefined}
            onError={(e) => {
               console.error("Video Error:", e);
               setError("Playback failed. Format may not be supported on this device.");
            }}
          />
        </div>
      );
    }

    if (textContent) return <div className="viewer-text-container"><pre className="viewer-text">{textContent}</pre></div>;
    if (mime.includes('pdf')) return <div className="viewer-pdf-container"><iframe src={src} className="viewer-pdf" /></div>;
    
    return <div className="viewer-loading">Loading...</div>;
  };

  return (
    <div className="file-viewer-overlay" onClick={onClose}>
      <div className="file-viewer-modal" onClick={e => e.stopPropagation()}>
        <div className="viewer-header">
          <div className="viewer-title">
            <h2>{file.name}</h2>
            <span className="viewer-mime-type">{loading ? 'Decrypting...' : file.mimeType}</span>
          </div>
          <button onClick={onClose} className="viewer-close-btn">×</button>
        </div>
        <div className="viewer-content">
          {renderMedia()}
        </div>
      </div>
    </div>
  );
};

export default FileViewer;
import React, { useEffect, useRef, useState } from 'react';
import { format } from 'date-fns';
import api from '../../api';
import { formatSize, iconOf, kindOf } from './vaultUtils';
import { isDialogOpen } from './Dialogs';
import './FileViewer.css';

const TEXT_PREVIEW_BYTES = 1024 * 1024; // 1 MB

// Text preview: only the first 1 MB is requested (Range), never the whole file.
function TextPreview({ file, onSessionExpired }) {
  const [state, setState] = useState({ loading: true, text: '', error: '' });
  const truncated = file.size > TEXT_PREVIEW_BYTES;

  useEffect(() => {
    const ctrl = new AbortController();
    setState({ loading: true, text: '', error: '' });
    fetch(api.vault.contentUrl(file.id), {
      credentials: 'same-origin',
      signal: ctrl.signal,
      headers: truncated ? { Range: `bytes=0-${TEXT_PREVIEW_BYTES - 1}` } : {},
    })
      .then((r) => {
        if (r.status === 401) {
          onSessionExpired();
          throw new Error('Session expired');
        }
        if (!r.ok) throw new Error(`Could not load file (${r.status})`);
        return r.text();
      })
      .then((text) => setState({ loading: false, text, error: '' }))
      .catch((e) => {
        if (e.name !== 'AbortError') setState({ loading: false, text: '', error: e.message });
      });
    return () => ctrl.abort();
  }, [file.id, truncated, onSessionExpired]);

  if (state.loading) return <div className="vv-status"><span className="vv-spinner" />Loading…</div>;
  if (state.error) return <ErrorState file={file} message={state.error} />;
  return (
    <div className="vv-text-wrap">
      {truncated && (
        <div className="vv-note">
          Showing the first 1 MB of {formatSize(file.size)}.{' '}
          <a href={api.vault.contentUrl(file.id, { download: true })} download>Download</a> to see all.
        </div>
      )}
      <pre className="vv-text">{state.text}</pre>
    </div>
  );
}

function ErrorState({ file, message }) {
  return (
    <div className="vv-status vv-error">
      <span className="vv-big-icon">⚠️</span>
      <p>{message || 'This file could not be displayed.'}</p>
      <a className="vv-btn" href={api.vault.contentUrl(file.id, { download: true })} download>
        Download instead
      </a>
    </div>
  );
}

function Content({ file, onSessionExpired }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const kind = kindOf(file);
  const src = api.vault.contentUrl(file.id);
  const poster = file.hasThumb ? api.vault.thumbUrl(file.id) : undefined;
  const onError = () => setFailed(true);

  if (failed) {
    const msg = kind === 'video' || kind === 'audio'
      ? 'Playback failed. The format may not be supported on this device.'
      : 'This file could not be loaded.';
    return <ErrorState file={file} message={msg} />;
  }

  switch (kind) {
    case 'image':
    case 'gif':
      return (
        <div className="vv-media">
          {!loaded && <div className="vv-status vv-overlay-status"><span className="vv-spinner" /></div>}
          <img
            src={src}
            alt={file.name}
            className="vv-image"
            decoding="async"
            draggable={false}
            onLoad={() => setLoaded(true)}
            onError={onError}
          />
        </div>
      );
    case 'video':
      return (
        <div className="vv-media">
          <video
            src={src}
            className="vv-video"
            controls
            autoPlay
            playsInline
            preload="metadata"
            poster={poster}
            onError={onError}
          />
        </div>
      );
    case 'audio':
      return (
        <div className="vv-audio">
          {poster ? <img src={poster} alt="" className="vv-audio-art" /> : <span className="vv-big-icon">🎵</span>}
          <div className="vv-audio-name">{file.name}</div>
          <audio src={src} controls autoPlay preload="metadata" onError={onError} />
        </div>
      );
    case 'pdf':
      return (
        <div className="vv-pdf-wrap">
          <iframe src={src} title={file.name} className="vv-pdf" />
          <a className="vv-pdf-open" href={src} target="_blank" rel="noopener noreferrer">
            Open in new tab
          </a>
        </div>
      );
    case 'text':
      return <TextPreview file={file} onSessionExpired={onSessionExpired} />;
    default:
      return (
        <div className="vv-status">
          <span className="vv-big-icon">{iconOf(file)}</span>
          <p>No preview for this file type.</p>
          <p className="vv-dim">{file.mimeType || 'unknown type'} · {formatSize(file.size)}</p>
          <a className="vv-btn" href={api.vault.contentUrl(file.id, { download: true })} download>
            Download
          </a>
        </div>
      );
  }
}

/**
 * Full-screen viewer.
 * Props: files (current filtered list), index, onIndexChange(i), onClose(),
 *        onAction(file, 'rename'|'hide'|'delete'), onSessionExpired()
 */
const FileViewer = ({ files, index, onIndexChange, onClose, onAction, onSessionExpired }) => {
  const file = files[index];
  const count = files.length;
  const hasPrev = index > 0;
  const hasNext = index < count - 1;
  const touch = useRef(null);
  const [chrome, setChrome] = useState(true);

  // Keep latest values for the key handler without re-binding it.
  const live = useRef();
  live.current = { index, hasPrev, hasNext, onIndexChange, onClose };

  useEffect(() => {
    const onKey = (e) => {
      if (isDialogOpen()) return;
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const s = live.current;
      if (e.key === 'Escape') {
        e.preventDefault();
        s.onClose();
      } else if (e.key === 'ArrowLeft' && s.hasPrev && tag !== 'VIDEO' && tag !== 'AUDIO') {
        e.preventDefault();
        s.onIndexChange(s.index - 1);
      } else if (e.key === 'ArrowRight' && s.hasNext && tag !== 'VIDEO' && tag !== 'AUDIO') {
        e.preventDefault();
        s.onIndexChange(s.index + 1);
      }
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  if (!file) return null;
  const kind = kindOf(file);

  const onTouchStart = (e) => {
    if (e.touches.length !== 1) { touch.current = null; return; }
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY, time: Date.now() };
  };
  const onTouchEnd = (e) => {
    const start = touch.current;
    touch.current = null;
    if (!start || e.changedTouches.length !== 1) return;
    // Ignore swipes that start on media controls / scrollable text.
    if (e.target.closest('video, audio, .vv-text-wrap, iframe')) return;
    if (window.visualViewport && window.visualViewport.scale > 1.05) return; // user is zoomed in
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - start.time < 800) {
      if (dx < 0 && hasNext) onIndexChange(index + 1);
      else if (dx > 0 && hasPrev) onIndexChange(index - 1);
    } else if (dy > 110 && Math.abs(dy) > Math.abs(dx) * 1.5 && (kind === 'image' || kind === 'gif')) {
      onClose(); // swipe down to close on images
    }
  };

  const onStageClick = (e) => {
    // Tap on empty area / image toggles the toolbars on touch screens.
    if (!window.matchMedia('(hover: none)').matches) return;
    if (e.target === e.currentTarget || e.target.classList.contains('vv-image') || e.target.classList.contains('vv-media')) {
      setChrome((c) => !c);
    }
  };

  let date = '';
  try { date = format(new Date(file.createdAt), 'd MMM yyyy, HH:mm'); } catch { /* ignore */ }

  return (
    <div className={`vv-overlay${chrome ? '' : ' vv-no-chrome'}`} role="dialog" aria-modal="true" aria-label={file.name}>
      <header className="vv-header">
        <button className="vv-icon-btn" onClick={onClose} aria-label="Close (Esc)" title="Close (Esc)">✕</button>
        <div className="vv-title">
          <h2 title={file.name}>{file.name}</h2>
          <span>
            {formatSize(file.size)}{date && ` · ${date}`}{count > 1 && ` · ${index + 1} / ${count}`}
            {file.hidden && ' · 🔒 private'}
          </span>
        </div>
        <div className="vv-actions">
          <a
            className="vv-icon-btn"
            href={api.vault.contentUrl(file.id, { download: true })}
            download={file.name}
            aria-label="Download"
            title="Download"
          >⤓</a>
          <button className="vv-icon-btn" onClick={() => onAction(file, 'rename')} aria-label="Rename" title="Rename">✎</button>
          <button
            className="vv-icon-btn"
            onClick={() => onAction(file, 'hide')}
            aria-label={file.hidden ? 'Make public' : 'Make private'}
            title={file.hidden ? 'Make public' : 'Make private'}
          >{file.hidden ? '👁' : '🙈'}</button>
          <button className="vv-icon-btn danger" onClick={() => onAction(file, 'delete')} aria-label="Delete" title="Delete">🗑</button>
        </div>
      </header>

      <div className="vv-stage" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onClick={onStageClick}>
        {/* key resets load/error state when navigating */}
        <Content key={file.id} file={file} onSessionExpired={onSessionExpired} />
      </div>

      {hasPrev && (
        <button className="vv-nav vv-prev" onClick={() => onIndexChange(index - 1)} aria-label="Previous (←)" title="Previous (←)">‹</button>
      )}
      {hasNext && (
        <button className="vv-nav vv-next" onClick={() => onIndexChange(index + 1)} aria-label="Next (→)" title="Next (→)">›</button>
      )}
    </div>
  );
};

export default FileViewer;

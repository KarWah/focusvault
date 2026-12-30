import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  House, Images, Film, Download, FileText, Folder, Music, File, Play, Check, X, ArrowUp, ChevronRight,
} from 'lucide-react';
import api, { ApiError } from '../../api';
import { formatSize } from './vaultUtils';
import './CustomFilePicker.css';

const PLACES = [
  ['home', House, 'Home'],
  ['pictures', Images, 'Pictures'],
  ['videos', Film, 'Videos'],
  ['downloads', Download, 'Downloads'],
  ['documents', FileText, 'Documents'],
];

const matchesFilter = (item, filter) => {
  if (item.isDirectory || filter === 'all') return true;
  const m = item.mimeType || '';
  if (filter === 'images') return m.startsWith('image/');
  if (filter === 'videos') return m.startsWith('video/');
  if (filter === 'media') return m.startsWith('image/') || m.startsWith('video/');
  return true;
};

const itemIcon = (item) => {
  if (item.isDirectory) return Folder;
  const m = item.mimeType || '';
  if (m.startsWith('image/')) return Images;
  if (m.startsWith('video/')) return Film;
  if (m.startsWith('audio/')) return Music;
  if (m === 'application/pdf' || m.startsWith('text/')) return FileText;
  return File;
};

const PickerItem = memo(function PickerItem({ item, selected }) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const m = item.mimeType || '';
  const canThumb = !item.isDirectory && (m.startsWith('image/') || m.startsWith('video/')) && !thumbFailed;
  const Icon = itemIcon(item);
  return (
    <div
      className={`cfp-item${selected ? ' selected' : ''}${item.isDirectory ? ' dir' : ''}`}
      data-path={item.path}
      role="button"
      tabIndex={0}
      title={item.name}
    >
      <div className="cfp-preview">
        {canThumb ? (
          <img
            src={api.local.thumbUrl(item.path)}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setThumbFailed(true)}
          />
        ) : (
          <span className="cfp-icon"><Icon strokeWidth={item.isDirectory ? 1.3 : 1.5} fill={item.isDirectory ? 'currentColor' : 'none'} fillOpacity={0.18} /></span>
        )}
        {m.startsWith('video/') && <span className="cfp-video"><Play fill="currentColor" strokeWidth={0} /></span>}
        {!item.isDirectory && <span className="cfp-check"><Check strokeWidth={3} /></span>}
      </div>
      <div className="cfp-name">{item.name}</div>
      {!item.isDirectory && <div className="cfp-size">{formatSize(item.size)}</div>}
    </div>
  );
});

/**
 * Browse this PC's files (only offered when api.client().local is true).
 * onSelect(paths[]) is called with the chosen absolute paths.
 */
const CustomFilePicker = ({ onSelect, onClose, filter = 'all', onSessionExpired, title = 'Import from this PC' }) => {
  const [places, setPlaces] = useState({});
  const [dir, setDir] = useState(null); // { path, parent, items }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [showHiddenFiles, setShowHiddenFiles] = useState(false);
  const anchor = useRef(null);
  const reqSeq = useRef(0);

  const fail = useCallback((e) => {
    if (e instanceof ApiError && e.status === 401) { onSessionExpired?.(); return; }
    setError(e.status === 403 ? 'Browsing this PC is only available on the PC itself.' : e.message);
  }, [onSessionExpired]);

  const open = useCallback(async (path) => {
    const seq = ++reqSeq.current;
    setLoading(true);
    setError('');
    try {
      const res = await api.local.dir(path);
      if (seq !== reqSeq.current) return;
      setDir(res);
      setSelected(new Set());
      anchor.current = null;
    } catch (e) {
      if (seq === reqSeq.current) fail(e);
    }
    if (seq === reqSeq.current) setLoading(false);
  }, [fail]);

  useEffect(() => {
    (async () => {
      try {
        const p = await api.local.places();
        setPlaces(p || {});
        open(p?.home || '/');
      } catch (e) {
        fail(e);
        setLoading(false);
      }
    })();
  }, [open, fail]);

  const items = useMemo(() => {
    if (!dir) return [];
    return dir.items
      .filter((it) => (showHiddenFiles || !it.name.startsWith('.')) && matchesFilter(it, filter))
      .sort((a, b) => (b.isDirectory - a.isDirectory) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  }, [dir, filter, showHiddenFiles]);

  const fileItems = useMemo(() => items.filter((i) => !i.isDirectory), [items]);

  const toggle = (path, e) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (e?.shiftKey && anchor.current) {
        const paths = fileItems.map((i) => i.path);
        const a = paths.indexOf(anchor.current);
        const b = paths.indexOf(path);
        if (a !== -1 && b !== -1) {
          const [lo, hi] = a < b ? [a, b] : [b, a];
          for (let i = lo; i <= hi; i++) next.add(paths[i]);
          return next;
        }
      }
      if (next.has(path)) next.delete(path); else next.add(path);
      return next;
    });
    anchor.current = path;
  };

  const itemFromEvent = (e) => {
    const el = e.target.closest('[data-path]');
    if (!el) return null;
    return items.find((i) => i.path === el.dataset.path) || null;
  };

  const onGridClick = (e) => {
    const item = itemFromEvent(e);
    if (!item) return;
    if (item.isDirectory) open(item.path);
    else toggle(item.path, e);
  };

  const onGridDoubleClick = (e) => {
    const item = itemFromEvent(e);
    if (item && !item.isDirectory) onSelect([item.path]);
  };

  const onGridKey = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const item = itemFromEvent(e);
    if (!item) return;
    e.preventDefault();
    e.stopPropagation();
    if (item.isDirectory) open(item.path); else toggle(item.path, e);
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      else if (e.key === 'Backspace' && dir?.parent) { e.preventDefault(); open(dir.parent); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [dir, open, onClose]);

  const allSelected = fileItems.length > 0 && fileItems.every((i) => selected.has(i.path));
  const selectAll = () => setSelected(allSelected ? new Set() : new Set(fileItems.map((i) => i.path)));

  // Breadcrumb from the absolute path
  const crumbs = useMemo(() => {
    if (!dir?.path) return [];
    const parts = dir.path.split('/').filter(Boolean);
    return parts.map((name, i) => ({ name, path: '/' + parts.slice(0, i + 1).join('/') }));
  }, [dir]);

  return (
    <div className="cfp-overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cfp-modal" role="dialog" aria-modal="true" aria-label={title}>
        <header className="cfp-header">
          <h2>{title}</h2>
          <button onClick={onClose} className="cfp-close" aria-label="Close"><X /></button>
        </header>

        <div className="cfp-body">
          <nav className="cfp-places">
            {PLACES.map(([key, Icon, label]) => (
              <button
                key={key}
                className={places[key] && dir?.path === places[key] ? 'active' : ''}
                onClick={() => places[key] && open(places[key])}
                disabled={!places[key]}
              >
                <Icon />{label}
              </button>
            ))}
          </nav>

          <div className="cfp-main">
            <div className="cfp-bar">
              <button className="cfp-up" onClick={() => dir?.parent && open(dir.parent)} disabled={!dir?.parent} aria-label="Up one folder" title="Up (Backspace)"><ArrowUp /></button>
              <div className="cfp-crumbs">
                <button onClick={() => open('/')} aria-label="Root">/</button>
                {crumbs.map((c) => (
                  <React.Fragment key={c.path}>
                    <ChevronRight className="cfp-sep" />
                    <button onClick={() => open(c.path)}>{c.name}</button>
                  </React.Fragment>
                ))}
              </div>
            </div>

            <div
              className="cfp-grid"
              onClick={onGridClick}
              onDoubleClick={onGridDoubleClick}
              onKeyDown={onGridKey}
            >
              {loading && !dir ? (
                <div className="cfp-state">Loading…</div>
              ) : error ? (
                <div className="cfp-state cfp-error">{error}</div>
              ) : items.length === 0 ? (
                <div className="cfp-state">This folder is empty</div>
              ) : (
                items.map((item) => (
                  <PickerItem key={item.path} item={item} selected={selected.has(item.path)} />
                ))
              )}
              {loading && dir && <div className="cfp-loading-bar" />}
            </div>
          </div>
        </div>

        <footer className="cfp-footer">
          <div className="cfp-footer-left">
            <button className="cfp-btn ghost" onClick={selectAll} disabled={!fileItems.length}>
              {allSelected ? 'Select none' : 'Select all'}
            </button>
            <label className="cfp-toggle">
              <input type="checkbox" checked={showHiddenFiles} onChange={(e) => setShowHiddenFiles(e.target.checked)} />
              Hidden files
            </label>
          </div>
          <span className="cfp-count">{selected.size ? `${selected.size} selected` : 'Tap files to select'}</span>
          <button onClick={onClose} className="cfp-btn">Cancel</button>
          <button
            onClick={() => onSelect(Array.from(selected))}
            className="cfp-btn primary"
            disabled={!selected.size}
          >
            Import{selected.size ? ` (${selected.size})` : ''}
          </button>
        </footer>
      </div>
    </div>
  );
};

export default CustomFilePicker;

// Pick an image / GIF / video for the theme: from the vault, from theme assets,
// or import a new one (upload from this device, or browse this PC when local).
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X, Check, Upload, Monitor, Play, Images, Sparkles, Film, Layers, Trash2, Flame,
} from 'lucide-react';
import api from '../../api';
import { kindOf, isThemeMedia } from './vaultUtils';
import CustomFilePicker from './CustomFilePicker';
import { confirmDialog, toast } from './Dialogs';
import './MediaPicker.css';

const FILTERS = [
  { key: 'all', label: 'All', Icon: Flame },
  { key: 'image', label: 'Photos', Icon: Images },
  { key: 'gif', label: 'GIFs', Icon: Sparkles },
  { key: 'video', label: 'Videos', Icon: Film },
];

const Tile = memo(function Tile({ file, selected, removable }) {
  const [failed, setFailed] = useState(false);
  const kind = kindOf(file);
  return (
    <div className={`mp-tile${selected ? ' selected' : ''}`} data-id={file.id} role="button" tabIndex={0} aria-label={file.name} aria-pressed={selected}>
      {file.hasThumb && !failed ? (
        <img src={api.vault.thumbUrl(file.id)} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)} />
      ) : (
        <span className="mp-tile-icon">{kind === 'video' ? <Film /> : <Images />}</span>
      )}
      {kind === 'video' && <span className="mp-tag"><Play fill="currentColor" strokeWidth={0} /></span>}
      {kind === 'gif' && <span className="mp-tag">GIF</span>}
      <span className="mp-check" aria-hidden="true"><Check strokeWidth={3} /></span>
      {removable && (
        <button className="mp-remove" data-remove="1" aria-label="Delete theme asset" title="Delete theme asset"><Trash2 /></button>
      )}
    </div>
  );
});

/**
 * Props:
 *  title, multiple (pick several then confirm), isLocal, hiddenUnlocked,
 *  onPick(files[]) -> may return a promise, onClose(), onSessionExpired()
 */
const MediaPicker = ({ title, multiple = false, isLocal, hiddenUnlocked, onPick, onClose, onSessionExpired }) => {
  const [tab, setTab] = useState('vault');
  const [filter, setFilter] = useState('all');
  const [vaultFiles, setVaultFiles] = useState(null);
  const [assets, setAssets] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [busy, setBusy] = useState(null); // { label, progress }
  const [showPc, setShowPc] = useState(false);
  const inputRef = useRef(null);

  const fail = useCallback((e, prefix) => {
    if (e?.status === 401) { onSessionExpired(); return; }
    toast(`${prefix}: ${e?.message || 'failed'}`, { type: 'error' });
  }, [onSessionExpired]);

  useEffect(() => {
    let alive = true;
    api.vault.listFiles(!!hiddenUnlocked)
      .catch((e) => (e.status === 403 ? api.vault.listFiles(false) : Promise.reject(e)))
      .then((r) => alive && setVaultFiles((r?.files || []).filter(isThemeMedia)))
      .catch((e) => { if (alive) { if (e.status === 401) onSessionExpired(); else setError(e.message); setVaultFiles([]); } });
    api.vault.listAssets()
      .then((r) => alive && setAssets((r?.files || []).filter(isThemeMedia)))
      .catch((e) => { if (alive) { if (e.status === 401) onSessionExpired(); setAssets([]); } });
    return () => { alive = false; };
  }, [hiddenUnlocked, onSessionExpired]);

  useEffect(() => {
    const onKey = (e) => {
      if (showPc) return;
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, showPc]);

  const source = tab === 'vault' ? vaultFiles : assets;
  const list = useMemo(
    () => (source || []).filter((f) => filter === 'all' || kindOf(f) === filter),
    [source, filter],
  );
  const byId = useMemo(() => {
    const m = new Map();
    for (const f of vaultFiles || []) m.set(f.id, f);
    for (const f of assets || []) m.set(f.id, f);
    return m;
  }, [vaultFiles, assets]);

  const finish = async (files) => {
    if (!files.length) return;
    setBusy({ label: 'Applying…', progress: null });
    try {
      await onPick(files);
    } finally {
      setBusy(null);
    }
  };

  const removeAsset = async (file) => {
    const ok = await confirmDialog({
      title: 'Delete theme asset?',
      message: 'Stickers using it are removed, and it stops being the background.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.vault.removeFile(file.id);
      setAssets((a) => a.filter((f) => f.id !== file.id));
      setSelected((s) => { const n = new Set(s); n.delete(file.id); return n; });
    } catch (e) {
      fail(e, 'Delete failed');
    }
  };

  const onGridClick = (e) => {
    const el = e.target.closest('[data-id]');
    if (!el || busy) return;
    const file = byId.get(el.dataset.id);
    if (!file) return;
    if (e.target.closest('[data-remove]')) { e.stopPropagation(); removeAsset(file); return; }
    if (!multiple) { finish([file]); return; }
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(file.id)) next.delete(file.id); else next.add(file.id);
      return next;
    });
  };
  const onGridKey = (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-id]')) {
      e.preventDefault();
      onGridClick(e);
    }
  };

  // New imports become theme assets and are used straight away.
  const imported = (res, attempted) => {
    const added = (res?.files || []).filter(isThemeMedia);
    const errors = res?.errors || [];
    if (errors.length) {
      toast(`${errors.length} of ${attempted} could not be imported`, {
        type: 'error',
        details: errors.map((er) => `${er.name || (er.path || '').split('/').pop()}: ${er.error}`),
      });
    }
    if ((res?.files || []).length > added.length) toast('Only images, GIFs and videos can be used in the theme', { type: 'error' });
    if (!added.length) return;
    setAssets((a) => [...added, ...(a || [])]);
    setTab('assets');
    finish(added);
  };

  const onUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    setBusy({ label: `Uploading ${files.length > 1 ? `${files.length} files` : files[0].name}`, progress: 0 });
    try {
      const res = await api.vault.upload(files, (p) => setBusy((b) => (b ? { ...b, progress: p } : b)), { asset: true });
      setBusy(null);
      imported(res, files.length);
    } catch (err) {
      setBusy(null);
      fail(err, 'Upload failed');
    }
  };

  const onPcSelect = async (paths) => {
    setShowPc(false);
    if (!paths.length) return;
    setBusy({ label: `Importing ${paths.length} file${paths.length > 1 ? 's' : ''}…`, progress: null });
    try {
      const res = await api.vault.importLocal(paths, { asset: true });
      setBusy(null);
      imported(res, paths.length);
    } catch (err) {
      setBusy(null);
      fail(err, 'Import failed');
    }
  };

  const loading = source === null;
  const pct = busy?.progress != null ? Math.round(busy.progress * 100) : null;

  return (
    <div className="mp-overlay" onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="mp-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <span className="mp-grabber" aria-hidden="true" />
        <header className="mp-head">
          <div>
            <h2>{title}</h2>
            <p>Images, GIFs and videos from your vault</p>
          </div>
          <button className="mp-x" onClick={onClose} aria-label="Close"><X /></button>
        </header>

        <div className="mp-sources">
          <button className="mp-source" onClick={() => inputRef.current?.click()} disabled={!!busy}>
            <Upload /><span><strong>Upload</strong><small>from this device</small></span>
          </button>
          {isLocal && (
            <button className="mp-source" onClick={() => setShowPc(true)} disabled={!!busy}>
              <Monitor /><span><strong>Browse this PC</strong><small>folders & previews</small></span>
            </button>
          )}
        </div>

        <div className="mp-bar">
          <div className="mp-tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'vault'} className={tab === 'vault' ? 'active' : ''} onClick={() => setTab('vault')}>
              <Flame /> Vault <span>{vaultFiles?.length ?? ''}</span>
            </button>
            <button role="tab" aria-selected={tab === 'assets'} className={tab === 'assets' ? 'active' : ''} onClick={() => setTab('assets')}>
              <Layers /> Theme assets <span>{assets?.length ?? ''}</span>
            </button>
          </div>
          <div className="mp-filters">
            {FILTERS.map(({ key, label, Icon }) => (
              <button key={key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)} aria-pressed={filter === key} title={label}>
                <Icon /><span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="mp-body">
          {busy && (
            <div className="mp-busy" role="status">
              <span>{pct === 100 ? 'Encrypting & saving…' : busy.label}</span>
              <div className={`mp-track${pct == null || pct === 100 ? ' indeterminate' : ''}`}>
                <div style={pct == null || pct === 100 ? undefined : { width: `${pct}%` }} />
              </div>
            </div>
          )}
          {loading ? (
            <div className="mp-state"><span className="mp-spinner" /></div>
          ) : list.length === 0 ? (
            <div className="mp-state">
              <Sparkles />
              <p>
                {error || (tab === 'assets'
                  ? 'No theme assets yet. Upload a file above: it is kept for the theme only, out of your vault list.'
                  : 'No matching media in the vault yet.')}
              </p>
            </div>
          ) : (
            <div className="mp-grid" onClick={onGridClick} onKeyDown={onGridKey}>
              {list.map((f) => (
                <Tile key={f.id} file={f} selected={selected.has(f.id)} removable={tab === 'assets'} />
              ))}
            </div>
          )}
        </div>

        {multiple && (
          <footer className="mp-foot">
            <span>{selected.size ? `${selected.size} selected` : 'Tap to choose one or more'}</span>
            <button className="mp-btn" onClick={onClose}>Cancel</button>
            <button
              className="mp-btn primary"
              disabled={!selected.size || !!busy}
              onClick={() => finish(Array.from(selected).map((id) => byId.get(id)).filter(Boolean))}
            >
              Add{selected.size > 1 ? ` ${selected.size}` : ''}
            </button>
          </footer>
        )}

        <input ref={inputRef} type="file" accept="image/*,video/*" multiple={multiple} hidden onChange={onUpload} />
      </div>

      {showPc && (
        <CustomFilePicker
          filter="media"
          title="Choose from this PC"
          onSelect={onPcSelect}
          onClose={() => setShowPc(false)}
          onSessionExpired={onSessionExpired}
        />
      )}
    </div>
  );
};

export default MediaPicker;

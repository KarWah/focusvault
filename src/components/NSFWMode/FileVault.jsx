import React, {
  useCallback, useDeferredValue, useEffect, useMemo, useRef, useState,
} from 'react';
import api from '../../api';
import FileBrowser from './FileBrowser';
import FileViewer from './FileViewer';
import ThemeCustomizer from './ThemeCustomizer';
import DraggableSticker from './DraggableSticker';
import CustomFilePicker from './CustomFilePicker';
import HiddenPinModal from './HiddenPinModal';
import {
  ToastHost, DialogHost, toast, confirmDialog, promptDialog, isDialogOpen,
} from './Dialogs';
import { CATEGORIES, SORTS, DEFAULT_THEME, categoryOf, sortFiles } from './vaultUtils';
import './FileVault.css';

// ---------- icons ----------
const Svg = ({ children, size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
const EyeIcon = () => <Svg><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></Svg>;
const EyeOffIcon = () => (
  <Svg>
    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
    <line x1="1" y1="1" x2="23" y2="23" />
  </Svg>
);
const LockIcon = () => <Svg><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></Svg>;
const PlusIcon = () => <Svg size={22}><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></Svg>;
const PaletteIcon = () => (
  <Svg>
    <circle cx="13.5" cy="6.5" r="1.2" /><circle cx="17.5" cy="10.5" r="1.2" /><circle cx="8.5" cy="7.5" r="1.2" /><circle cx="6.5" cy="12.5" r="1.2" />
    <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.5-.67 1.5-1.5 0-.39-.15-.74-.39-1.01-.23-.26-.38-.61-.38-.99 0-.83.67-1.5 1.5-1.5H16c3.31 0 6-2.69 6-6 0-4.96-4.49-9-10-9z" />
  </Svg>
);
const CheckSquareIcon = () => <Svg><polyline points="9 11 12 14 22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></Svg>;
const SearchIcon = () => <Svg size={18}><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></Svg>;
const GridIcon = () => <Svg size={18}><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /></Svg>;
const ListIcon = () => <Svg size={18}><line x1="8" y1="6" x2="21" y2="6" /><line x1="8" y1="12" x2="21" y2="12" /><line x1="8" y1="18" x2="21" y2="18" /><line x1="3" y1="6" x2="3.01" y2="6" /><line x1="3" y1="12" x2="3.01" y2="12" /><line x1="3" y1="18" x2="3.01" y2="18" /></Svg>;

const NARROW_QUERY = '(max-width: 768px)';
const store = {
  get: (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const baseName = (p = '') => p.split(/[\\/]/).pop();

function UploadBar({ upload }) {
  if (!upload) return null;
  const pct = upload.progress == null ? null : Math.round(upload.progress * 100);
  const processing = pct === 100;
  const indeterminate = pct == null || processing;
  return (
    <div className="vlt-upload" role="status">
      <div className="vlt-upload-text">
        <span>{processing ? 'Encrypting & saving…' : upload.label}</span>
        {!indeterminate && <span>{pct}%</span>}
      </div>
      <div className={`vlt-upload-track${indeterminate ? ' indeterminate' : ''}`}>
        <div className="vlt-upload-fill" style={indeterminate ? undefined : { width: `${pct}%` }} />
      </div>
    </div>
  );
}

const FileVault = ({ onLock }) => {
  const onLockRef = useRef(onLock);
  onLockRef.current = onLock;

  // ---- data ----
  const [files, setFiles] = useState([]);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [loadState, setLoadState] = useState('loading'); // loading | ready | error
  const [loadError, setLoadError] = useState('');
  const [status, setStatus] = useState({ hasPin: false, hiddenUnlocked: false });
  const [isLocal, setIsLocal] = useState(false);
  const [theme, setTheme] = useState(DEFAULT_THEME);
  const [stickers, setStickers] = useState([]);

  // ---- view state ----
  const [showHidden, setShowHidden] = useState(false);
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [sortBy, setSortBy] = useState(() => store.get('vault.sort', 'date-desc'));
  const [viewMode, setViewMode] = useState(() => store.get('vault.view', 'grid'));
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [viewerId, setViewerId] = useState(null);
  const [upload, setUpload] = useState(null); // { label, progress: 0..1 | null }
  const [pinModal, setPinModal] = useState(null); // 'verify' | 'setup' | 'change'
  const [showPicker, setShowPicker] = useState(false);
  const [showImportMenu, setShowImportMenu] = useState(false);
  const [showTheme, setShowTheme] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW_QUERY).matches);

  const fileInputRef = useRef(null);
  const searchRef = useRef(null);
  const anchorRef = useRef(null);
  const dragDepth = useRef(0);
  const loadSeq = useRef(0);

  useEffect(() => store.set('vault.sort', sortBy), [sortBy]);
  useEffect(() => store.set('vault.view', viewMode), [viewMode]);

  useEffect(() => {
    const mq = window.matchMedia(NARROW_QUERY);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // ---- errors: 401 anywhere = session expired ----
  const handleError = useCallback((e, prefix) => {
    if (e?.status === 401) {
      onLockRef.current();
      return;
    }
    const msg = e?.message || 'Something went wrong';
    toast(prefix ? `${prefix}: ${msg}` : msg, { type: 'error' });
  }, []);

  // ---- loading ----
  const loadFiles = useCallback(async (includeHidden) => {
    const seq = ++loadSeq.current;
    try {
      const res = await api.vault.listFiles(includeHidden);
      if (seq !== loadSeq.current) return;
      setFiles(res?.files || []);
      setHiddenCount(res?.hiddenCount ?? 0);
      setLoadState('ready');
    } catch (e) {
      if (seq !== loadSeq.current) return;
      if (e.status === 401) { onLockRef.current(); return; }
      if (e.status === 403 && includeHidden) {
        setShowHidden(false);
        setStatus((s) => ({ ...s, hiddenUnlocked: false }));
        toast('Enter your PIN to see private files', { type: 'error' });
        return;
      }
      setLoadError(e.message || 'Could not load files');
      setLoadState('error');
    }
  }, []);

  useEffect(() => {
    loadFiles(showHidden);
  }, [showHidden, loadFiles]);

  useEffect(() => {
    api.vault.status()
      .then((s) => {
        if (s && s.unlocked === false) { onLockRef.current(); return; }
        setStatus({ hasPin: !!s?.hasPin, hiddenUnlocked: !!s?.hiddenUnlocked });
      })
      .catch((e) => e.status === 401 && onLockRef.current());
    api.client().then((c) => setIsLocal(!!c?.local)).catch(() => {});
    api.vault.getTheme()
      .then((r) => {
        if (r?.theme) {
          setTheme({ ...DEFAULT_THEME, ...r.theme, colors: { ...DEFAULT_THEME.colors, ...(r.theme.colors || {}) } });
        }
        setStickers(r?.stickers || []);
      })
      .catch((e) => e.status === 401 && onLockRef.current());
  }, []);

  // ---- derived lists (memoized) ----
  const visibleBase = useMemo(
    () => (showHidden ? files : files.filter((f) => !f.hidden)),
    [files, showHidden],
  );

  const counts = useMemo(() => {
    const c = { all: visibleBase.length };
    for (const f of visibleBase) {
      const k = categoryOf(f);
      c[k] = (c[k] || 0) + 1;
    }
    return c;
  }, [visibleBase]);

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    let list = visibleBase;
    if (category !== 'all') list = list.filter((f) => categoryOf(f) === category);
    if (q) list = list.filter((f) => f.name.toLowerCase().includes(q));
    return sortFiles(list, sortBy);
  }, [visibleBase, category, deferredSearch, sortBy]);

  const viewerIndex = viewerId ? filtered.findIndex((f) => f.id === viewerId) : -1;
  useEffect(() => {
    if (viewerId && viewerIndex === -1) setViewerId(null);
  }, [viewerId, viewerIndex]);

  // Latest values for stable callbacks
  const live = useRef({});
  live.current = { files, filtered, selectMode, showHidden, viewerId, status };

  // ---- selection ----
  const exitSelect = useCallback(() => {
    setSelectMode(false);
    setSelectedIds(new Set());
    anchorRef.current = null;
  }, []);

  const toggleSelect = useCallback((id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const selectRange = useCallback((id) => {
    const list = live.current.filtered;
    const a = list.findIndex((f) => f.id === anchorRef.current);
    const b = list.findIndex((f) => f.id === id);
    if (a === -1 || b === -1) { toggleSelect(id); return; }
    const [lo, hi] = a < b ? [a, b] : [b, a];
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (let i = lo; i <= hi; i++) next.add(list[i].id);
      return next;
    });
  }, [toggleSelect]);

  const onItemClick = useCallback((id, e) => {
    if (e.shiftKey && anchorRef.current && anchorRef.current !== id) {
      setSelectMode(true);
      selectRange(id);
    } else if (e.ctrlKey || e.metaKey) {
      setSelectMode(true);
      toggleSelect(id);
      anchorRef.current = id;
    } else if (live.current.selectMode) {
      toggleSelect(id);
      anchorRef.current = id;
    } else {
      anchorRef.current = id;
      setViewerId(id);
    }
  }, [selectRange, toggleSelect]);

  const onLongPress = useCallback((id) => {
    setSelectMode(true);
    setSelectedIds((prev) => new Set(prev).add(id));
    anchorRef.current = id;
  }, []);

  // ---- file mutations ----
  // If the open viewer shows one of `ids` and they leave the list, move to a neighbour.
  const moveViewerAway = (ids) => {
    const { viewerId: vid, filtered: list } = live.current;
    if (!vid || !ids.includes(vid)) return;
    const gone = new Set(ids);
    const i = list.findIndex((f) => f.id === vid);
    const next = list.slice(i + 1).find((f) => !gone.has(f.id))
      || list.slice(0, Math.max(0, i)).reverse().find((f) => !gone.has(f.id));
    setViewerId(next ? next.id : null);
  };

  const applyHidden = (ids, hidden) => {
    const idSet = new Set(ids);
    let delta = 0;
    for (const f of live.current.files) {
      if (idSet.has(f.id) && !!f.hidden !== hidden) delta += hidden ? 1 : -1;
    }
    setHiddenCount((c) => Math.max(0, c + delta));
    if (hidden && !live.current.showHidden) {
      moveViewerAway(ids);
      setFiles((prev) => prev.filter((f) => !idSet.has(f.id)));
    } else {
      setFiles((prev) => prev.map((f) => (idSet.has(f.id) ? { ...f, hidden } : f)));
    }
  };

  const removeFromState = (ids) => {
    const idSet = new Set(ids);
    const hiddenGone = live.current.files.filter((f) => idSet.has(f.id) && f.hidden).length;
    if (hiddenGone) setHiddenCount((c) => Math.max(0, c - hiddenGone));
    moveViewerAway(ids);
    setFiles((prev) => prev.filter((f) => !idSet.has(f.id)));
  };

  const renameFile = async (file) => {
    const dot = file.name.lastIndexOf('.');
    const name = await promptDialog({
      title: 'Rename file',
      value: file.name,
      selectUntil: dot > 0 ? dot : undefined,
      confirmLabel: 'Rename',
    });
    if (!name || name === file.name) return;
    try {
      const updated = await api.vault.updateFile(file.id, { name });
      setFiles((prev) => prev.map((f) => (f.id === file.id ? { ...f, ...(updated || { name }) } : f)));
      toast('Renamed', { type: 'success' });
    } catch (e) {
      handleError(e, 'Rename failed');
    }
  };

  const toggleHidden = async (file) => {
    const hidden = !file.hidden;
    try {
      await api.vault.updateFile(file.id, { hidden });
      applyHidden([file.id], hidden);
      if (hidden) {
        toast(live.current.status.hasPin
          ? 'Moved to private files'
          : 'Moved to private files. Use the eye icon to set a PIN and view them.', { type: 'success' });
      } else {
        toast('File is public again', { type: 'success' });
      }
    } catch (e) {
      if (e.status === 403) toast('Unlock private files with your PIN first', { type: 'error' });
      else handleError(e, 'Could not update file');
    }
  };

  const deleteFile = async (file) => {
    const ok = await confirmDialog({
      title: 'Delete file?',
      message: `“${file.name}” will be permanently deleted.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.vault.removeFile(file.id);
      removeFromState([file.id]);
      toast('Deleted', { type: 'success' });
    } catch (e) {
      handleError(e, 'Delete failed');
    }
  };

  const fileActions = useRef();
  fileActions.current = { rename: renameFile, hide: toggleHidden, delete: deleteFile };

  const runFileAction = useCallback((file, action) => {
    const fn = fileActions.current[action];
    if (fn) fn(file);
  }, []);

  const onItemAction = useCallback((id, action, e) => {
    if (action === 'select') {
      setSelectMode(true);
      if (e?.shiftKey && anchorRef.current) selectRange(id);
      else toggleSelect(id);
      anchorRef.current = id;
      return;
    }
    const file = live.current.files.find((f) => f.id === id);
    if (file) runFileAction(file, action);
  }, [runFileAction, selectRange, toggleSelect]);

  const selectedFiles = useMemo(
    () => (selectedIds.size ? files.filter((f) => selectedIds.has(f.id)) : []),
    [files, selectedIds],
  );
  const anySelectedHidden = selectedFiles.some((f) => f.hidden);
  const anySelectedPublic = selectedFiles.some((f) => !f.hidden);

  const runBulk = async (action) => {
    const ids = selectedFiles.map((f) => f.id);
    if (!ids.length) return;
    if (action === 'delete') {
      const ok = await confirmDialog({
        title: `Delete ${plural(ids.length, 'file')}?`,
        message: 'They will be permanently deleted. This cannot be undone.',
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!ok) return;
    }
    setBulkBusy(true);
    try {
      const res = await api.vault.bulk(ids, action);
      const n = res?.count ?? ids.length;
      if (action === 'delete') {
        removeFromState(ids);
        toast(`Deleted ${plural(n, 'file')}`, { type: 'success' });
      } else {
        applyHidden(ids, action === 'hide');
        toast(action === 'hide' ? `Moved ${plural(n, 'file')} to private` : `Made ${plural(n, 'file')} public`, { type: 'success' });
      }
      exitSelect();
    } catch (e) {
      if (e.status === 403) toast('Unlock private files with your PIN first', { type: 'error' });
      else handleError(e, 'Action failed');
    }
    setBulkBusy(false);
  };

  const allVisibleSelected = filtered.length > 0 && filtered.every((f) => selectedIds.has(f.id));
  const selectAllVisible = () => {
    setSelectedIds(allVisibleSelected ? new Set() : new Set(filtered.map((f) => f.id)));
  };

  // ---- import ----
  const finishImport = (res, attempted) => {
    const added = res?.files || [];
    const errors = res?.errors || [];
    if (added.length) {
      setFiles((prev) => {
        const have = new Set(prev.map((f) => f.id));
        return [...added.filter((f) => !have.has(f.id)), ...prev];
      });
    }
    if (errors.length) {
      toast(`Imported ${added.length} of ${attempted}. ${plural(errors.length, 'file')} failed:`, {
        type: 'error',
        details: errors.map((er) => `${er.name || baseName(er.path)}: ${er.error}`),
      });
    } else {
      toast(`Imported ${plural(added.length, 'file')}`, { type: 'success' });
    }
  };

  const uploadingRef = useRef(false);
  const busyToast = () => toast('Please wait for the current import to finish');

  const startUpload = async (list) => {
    if (!list.length) return;
    if (uploadingRef.current) { busyToast(); return; }
    uploadingRef.current = true;
    setUpload({ label: `Uploading ${plural(list.length, 'file')}`, progress: 0 });
    try {
      const res = await api.vault.upload(list, (p) => {
        setUpload((u) => (u ? { ...u, progress: p } : u));
      });
      finishImport(res, list.length);
    } catch (e) {
      handleError(e, 'Upload failed');
    }
    uploadingRef.current = false;
    setUpload(null);
  };

  const importLocalPaths = async (paths) => {
    setShowPicker(false);
    if (!paths.length) return;
    if (uploadingRef.current) { busyToast(); return; }
    uploadingRef.current = true;
    setUpload({ label: `Importing ${plural(paths.length, 'file')}…`, progress: null });
    try {
      const res = await api.vault.importLocal(paths);
      finishImport(res, paths.length);
    } catch (e) {
      handleError(e, 'Import failed');
    }
    uploadingRef.current = false;
    setUpload(null);
  };

  const onFileInput = (e) => {
    const list = Array.from(e.target.files || []);
    e.target.value = '';
    startUpload(list);
  };

  const openImport = () => {
    if (uploadingRef.current) { busyToast(); return; }
    if (isLocal) setShowImportMenu(true);
    else fileInputRef.current?.click();
  };

  // Drag & drop onto the vault (desktop)
  const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
  const onDragEnter = (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragOver(true);
  };
  const onDragOver = (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = (e) => {
    if (!hasFiles(e)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragOver(false);
  };
  const onDrop = (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);
    const list = [];
    let folders = 0;
    const items = Array.from(e.dataTransfer.items || []);
    if (items.length) {
      for (const it of items) {
        if (it.kind !== 'file') continue;
        const entry = it.webkitGetAsEntry ? it.webkitGetAsEntry() : null;
        if (entry && entry.isDirectory) { folders += 1; continue; }
        const f = it.getAsFile();
        if (f) list.push(f);
      }
    } else {
      list.push(...Array.from(e.dataTransfer.files || []));
    }
    if (folders) toast(`Skipped ${plural(folders, 'folder')}: drop files, not folders`, { type: 'error' });
    startUpload(list);
  };

  // ---- private files ----
  const togglePrivate = async () => {
    if (showHidden) {
      setShowHidden(false);
      setStatus((s) => ({ ...s, hiddenUnlocked: false }));
      exitSelect();
      api.vault.lockPrivate().catch(() => {});
      return;
    }
    let hasPin = status.hasPin;
    try {
      const s = await api.vault.status();
      hasPin = !!s.hasPin;
      setStatus({ hasPin, hiddenUnlocked: !!s.hiddenUnlocked });
    } catch (e) {
      if (e.status === 401) { onLockRef.current(); return; }
    }
    setPinModal(hasPin ? 'verify' : 'setup');
  };

  const onPinSuccess = () => {
    const mode = pinModal;
    setPinModal(null);
    setStatus({ hasPin: true, hiddenUnlocked: true });
    if (mode === 'change') {
      toast('PIN changed', { type: 'success' });
    } else {
      exitSelect();
      setShowHidden(true);
    }
  };

  const closePinModal = useCallback(() => setPinModal(null), []);
  const sessionExpired = useCallback(() => onLockRef.current(), []);

  // ---- theme & stickers ----
  const saveTheme = useCallback(async (t) => {
    try {
      await api.vault.saveTheme(t);
      setTheme(t);
      toast('Theme saved', { type: 'success' });
      return true;
    } catch (e) {
      handleError(e, 'Could not save theme');
      return false;
    }
  }, [handleError]);

  const addSticker = useCallback(async (imageData) => {
    try {
      const s = await api.vault.createSticker({
        imageData,
        x: 10 + Math.random() * 40,
        y: 10 + Math.random() * 40,
        width: 150,
        height: 150,
        zIndex: 10,
      });
      setStickers((prev) => [...prev, s]);
    } catch (e) {
      if (e.status === 401) { onLockRef.current(); return; }
      throw e;
    }
  }, []);

  const updateSticker = useCallback((id, changes) => {
    setStickers((prev) => prev.map((s) => (s.id === id ? { ...s, ...changes } : s)));
    api.vault.updateSticker(id, changes).catch((e) => handleError(e, 'Could not move sticker'));
  }, [handleError]);

  const deleteSticker = useCallback((id) => {
    setStickers((prev) => prev.filter((s) => s.id !== id));
    api.vault.removeSticker(id).catch((e) => handleError(e, 'Could not remove sticker'));
  }, [handleError]);

  const clearStickers = useCallback(() => {
    setStickers([]);
    api.vault.clearStickers().catch((e) => handleError(e, 'Could not remove stickers'));
  }, [handleError]);

  const closeTheme = useCallback(() => setShowTheme(false), []);

  // ---- lock ----
  const lock = async () => {
    try { await api.vault.lock(); } catch { /* session may already be gone */ }
    onLockRef.current();
  };

  // ---- vault-level keyboard (Ctrl+Shift+L is handled by App) ----
  const overlayOpen = !!(viewerId || pinModal || showTheme || showPicker || showImportMenu);
  useEffect(() => {
    if (overlayOpen) return undefined;
    const onKey = (e) => {
      if (isDialogOpen()) return;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if (e.key === 'Escape') {
        if (e.target === searchRef.current && searchRef.current.value) { setSearch(''); return; }
        if (live.current.selectMode) exitSelect();
      } else if (!typing && e.key === '/' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (!typing && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectMode(true);
        setSelectedIds(new Set(live.current.filtered.map((f) => f.id)));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [overlayOpen, exitSelect]);

  // ---- theme → CSS variables (scoped to the vault root) ----
  const rootStyle = useMemo(() => {
    const c = theme.colors || DEFAULT_THEME.colors;
    return {
      '--v-primary': c.primary,
      '--v-secondary': c.secondary,
      '--v-accent': c.accent,
      '--v-bg': c.background,
      '--v-surface-solid': c.surface,
      '--v-text': c.text,
    };
  }, [theme.colors]);

  const bgStyle = useMemo(() => (theme.backgroundImage ? {
    backgroundImage: `url(${theme.backgroundImage})`,
    backgroundSize: theme.backgroundSize || 'cover',
    backgroundPosition: theme.backgroundPosition || 'center center',
  } : null), [theme.backgroundImage, theme.backgroundSize, theme.backgroundPosition]);

  const activeCat = CATEGORIES.find((c) => c.key === category);

  // ---- content area ----
  let content;
  if (loadState === 'loading') {
    content = (
      <div className="vlt-state">
        <div className="vlt-spinner" />
        <p>Opening vault…</p>
      </div>
    );
  } else if (loadState === 'error') {
    content = (
      <div className="vlt-state">
        <span className="vlt-state-icon">⚠️</span>
        <p>{loadError}</p>
        <button className="vlt-btn primary" onClick={() => { setLoadState('loading'); loadFiles(showHidden); }}>Retry</button>
      </div>
    );
  } else if (visibleBase.length === 0) {
    content = (
      <div className="vlt-state">
        <span className="vlt-state-icon">🗃️</span>
        <h3>{showHidden ? 'No private files' : 'Your vault is empty'}</h3>
        <p>
          {showHidden
            ? 'Hide files to keep them here.'
            : narrow ? 'Add photos, videos or documents from your phone.' : 'Import files or drop them anywhere in this window.'}
        </p>
        {!showHidden && <button className="vlt-btn primary" onClick={openImport}>+ Import files</button>}
      </div>
    );
  } else if (filtered.length === 0) {
    content = (
      <div className="vlt-state">
        <span className="vlt-state-icon">🔍</span>
        <h3>No matches</h3>
        <p>
          {search.trim() ? `Nothing named “${search.trim()}”` : 'Nothing here'}
          {category !== 'all' && ` in ${activeCat?.label}`}.
        </p>
        <button className="vlt-btn" onClick={() => { setSearch(''); setCategory('all'); }}>Clear filters</button>
      </div>
    );
  } else {
    content = (
      <FileBrowser
        files={filtered}
        viewMode={viewMode}
        selectMode={selectMode}
        selectedIds={selectedIds}
        showHiddenBadge={showHidden}
        onItemClick={onItemClick}
        onItemAction={onItemAction}
        onLongPress={onLongPress}
      />
    );
  }

  return (
    <div
      className={`vlt-root${selectMode ? ' is-selecting' : ''}${bgStyle ? ' has-bg' : ''}`}
      style={rootStyle}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {bgStyle && <div className="vlt-bg" style={bgStyle} aria-hidden="true" />}

      {/* ---------- sidebar (desktop) ---------- */}
      <aside className="vlt-sidebar">
        <div className="vlt-brand">
          <span className="vlt-brand-mark"><LockIcon /></span>
          <span>Vault</span>
        </div>
        <nav className="vlt-cats" aria-label="Categories">
          {CATEGORIES.map((c) => (
            <button
              key={c.key}
              className={`vlt-cat${category === c.key ? ' active' : ''}`}
              onClick={() => setCategory(c.key)}
            >
              <span className="vlt-cat-icon" aria-hidden="true">{c.icon}</span>
              <span className="vlt-cat-label">{c.key === 'all' ? 'All files' : c.label}</span>
              <span className="vlt-cat-count">{counts[c.key] || 0}</span>
            </button>
          ))}
        </nav>
        <div className="vlt-sidebar-footer">
          <button className={`vlt-side-btn${showHidden ? ' active' : ''}`} onClick={togglePrivate}>
            {showHidden ? <EyeIcon /> : <EyeOffIcon />}
            <span>{showHidden ? 'Hide private files' : 'Private files'}</span>
            {!showHidden && hiddenCount > 0 && <span className="vlt-pill">{hiddenCount}</span>}
          </button>
          <button className="vlt-side-btn" onClick={() => setShowTheme(true)}>
            <PaletteIcon /><span>Customize</span>
          </button>
          <button className="vlt-side-btn lock" onClick={lock}>
            <LockIcon /><span>Lock vault</span>
          </button>
        </div>
      </aside>

      {/* ---------- main ---------- */}
      <main className="vlt-main">
        <header className="vlt-toolbar">
          <div className="vlt-mobile-title">
            <span className="vlt-brand-mark"><LockIcon /></span>
            <span>{showHidden ? 'Private' : 'Vault'}</span>
          </div>

          <label className="vlt-search">
            <SearchIcon />
            <input
              ref={searchRef}
              type="search"
              placeholder={`Search ${category !== 'all' && activeCat ? activeCat.label.toLowerCase() : 'files'}…`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search files"
              enterKeyHint="search"
            />
            {search && (
              <button className="vlt-search-clear" onClick={() => setSearch('')} aria-label="Clear search">×</button>
            )}
          </label>

          <div className="vlt-tools">
            <select
              className="vlt-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort files"
            >
              {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
            <div className="vlt-seg" role="group" aria-label="View">
              <button className={viewMode === 'grid' ? 'active' : ''} onClick={() => setViewMode('grid')} aria-label="Grid view" title="Grid view"><GridIcon /></button>
              <button className={viewMode === 'list' ? 'active' : ''} onClick={() => setViewMode('list')} aria-label="List view" title="List view"><ListIcon /></button>
            </div>
            <button
              className={`vlt-tool-btn vlt-desktop-only${selectMode ? ' active' : ''}`}
              onClick={() => (selectMode ? exitSelect() : setSelectMode(true))}
              title="Select files (Ctrl+A selects all)"
            >
              <CheckSquareIcon /><span>Select</span>
            </button>
            <button
              className={`vlt-tool-btn vlt-desktop-only vlt-eye${showHidden ? ' active' : ''}`}
              onClick={togglePrivate}
              title={showHidden ? 'Hide private files' : 'Show private files'}
              aria-label={showHidden ? 'Hide private files' : 'Show private files'}
            >
              {showHidden ? <EyeIcon /> : <EyeOffIcon />}
              {!showHidden && hiddenCount > 0 && <span className="vlt-badge">{hiddenCount}</span>}
            </button>
            <button className="vlt-btn primary vlt-desktop-only" onClick={openImport} disabled={!!upload}>
              <PlusIcon /><span>Import</span>
            </button>
          </div>
        </header>

        {/* category chips (narrow screens) */}
        <div className="vlt-chips" role="tablist" aria-label="Categories">
          {CATEGORIES.map((c) => (
            <button
              key={c.key}
              role="tab"
              aria-selected={category === c.key}
              className={`vlt-chip${category === c.key ? ' active' : ''}`}
              onClick={() => setCategory(c.key)}
            >
              <span aria-hidden="true">{c.icon}</span>
              <span>{c.label}</span>
              <span className="vlt-chip-count">{counts[c.key] || 0}</span>
            </button>
          ))}
        </div>

        {showHidden && (
          <div className="vlt-banner">
            <span>🔒 Showing private files</span>
            <button onClick={() => setPinModal('change')}>Change PIN</button>
            <button onClick={togglePrivate}>Done</button>
          </div>
        )}

        <UploadBar upload={upload} />

        {selectMode && (
          <div className="vlt-selbar" role="toolbar" aria-label="Selection">
            <button className="vlt-sel-close" onClick={exitSelect} aria-label="Cancel selection">✕</button>
            <span className="vlt-sel-count">{selectedIds.size ? `${selectedIds.size} selected` : 'Select files'}</span>
            <button className="vlt-sel-btn" onClick={selectAllVisible} disabled={!filtered.length}>
              {allVisibleSelected ? 'None' : 'All'}
            </button>
            {anySelectedPublic && (
              <button className="vlt-sel-btn" onClick={() => runBulk('hide')} disabled={bulkBusy}>🙈 <span>Hide</span></button>
            )}
            {showHidden && anySelectedHidden && (
              <button className="vlt-sel-btn" onClick={() => runBulk('unhide')} disabled={bulkBusy}>👁 <span>Unhide</span></button>
            )}
            <button className="vlt-sel-btn danger" onClick={() => runBulk('delete')} disabled={bulkBusy || !selectedIds.size}>
              🗑 <span>Delete</span>
            </button>
          </div>
        )}

        <div className="vlt-content">{content}</div>
      </main>

      {/* ---------- bottom nav (narrow screens) ---------- */}
      {!selectMode && (
        <nav className="vlt-bottom-nav" aria-label="Vault">
          <button className={showHidden ? 'active' : ''} onClick={togglePrivate}>
            <span className="vlt-nav-icon">
              {showHidden ? <EyeIcon /> : <EyeOffIcon />}
              {!showHidden && hiddenCount > 0 && <span className="vlt-badge">{hiddenCount}</span>}
            </span>
            <span>Private</span>
          </button>
          <button onClick={() => setSelectMode(true)} disabled={!filtered.length}>
            <span className="vlt-nav-icon"><CheckSquareIcon /></span>
            <span>Select</span>
          </button>
          <button className="vlt-nav-import" onClick={openImport} disabled={!!upload} aria-label="Import files">
            <span className="vlt-nav-icon"><PlusIcon /></span>
          </button>
          <button onClick={() => setShowTheme(true)}>
            <span className="vlt-nav-icon"><PaletteIcon /></span>
            <span>Theme</span>
          </button>
          <button onClick={lock}>
            <span className="vlt-nav-icon"><LockIcon /></span>
            <span>Lock</span>
          </button>
        </nav>
      )}

      {/* ---------- stickers (hidden on narrow screens) ---------- */}
      {!narrow && stickers.length > 0 && (
        <div className="vlt-stickers">
          {stickers.map((s) => (
            <DraggableSticker key={s.id} sticker={s} onUpdate={updateSticker} onDelete={deleteSticker} />
          ))}
        </div>
      )}

      {dragOver && (
        <div className="vlt-drop" aria-hidden="true">
          <div className="vlt-drop-inner">
            <PlusIcon />
            <span>Drop to add to the vault</span>
          </div>
        </div>
      )}

      {showImportMenu && (
        <div className="vlt-sheet-overlay" onPointerDown={(e) => e.target === e.currentTarget && setShowImportMenu(false)}>
          <div className="vlt-sheet" role="menu">
            <button role="menuitem" onClick={() => { setShowImportMenu(false); fileInputRef.current?.click(); }}>
              <span className="vlt-sheet-icon">⤒</span>
              <span><strong>Upload files…</strong><small>Use the system file dialog</small></span>
            </button>
            <button role="menuitem" onClick={() => { setShowImportMenu(false); setShowPicker(true); }}>
              <span className="vlt-sheet-icon">🖥️</span>
              <span><strong>Browse this PC…</strong><small>Pick many files with previews</small></span>
            </button>
            <button className="vlt-sheet-cancel" onClick={() => setShowImportMenu(false)}>Cancel</button>
          </div>
        </div>
      )}

      {viewerIndex !== -1 && (
        <FileViewer
          files={filtered}
          index={viewerIndex}
          onIndexChange={(i) => filtered[i] && setViewerId(filtered[i].id)}
          onClose={() => setViewerId(null)}
          onAction={runFileAction}
          onSessionExpired={sessionExpired}
        />
      )}

      {showTheme && (
        <ThemeCustomizer
          theme={theme}
          stickers={stickers}
          stickersVisible={!narrow}
          onSave={saveTheme}
          onClose={closeTheme}
          onStickerAdd={addSticker}
          onStickerDelete={deleteSticker}
          onStickersClear={clearStickers}
        />
      )}

      {showPicker && (
        <CustomFilePicker
          onSelect={importLocalPaths}
          onClose={() => setShowPicker(false)}
          onSessionExpired={sessionExpired}
        />
      )}

      {pinModal && (
        <HiddenPinModal
          mode={pinModal}
          onSuccess={onPinSuccess}
          onClose={closePinModal}
          onSessionExpired={sessionExpired}
        />
      )}

      <input ref={fileInputRef} type="file" multiple hidden onChange={onFileInput} />

      <DialogHost />
      <ToastHost />
    </div>
  );
};

export default FileVault;

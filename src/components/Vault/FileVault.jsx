import React, {
  useCallback, useDeferredValue, useEffect, useMemo, useRef, useState,
} from 'react';
import '@fontsource-variable/inter';
import '@fontsource/playfair-display/400-italic.css';
import '@fontsource/playfair-display/500-italic.css';
import {
  Eye, EyeOff, Lock, LockKeyhole, Plus, Palette, SquareCheckBig, Search, LayoutGrid, List, X,
  Upload, Monitor, TriangleAlert, SearchX, Flame, Trash2, Wallpaper, Sticker, Pencil, Download,
  KeyRound, ArrowUpDown, Check, Maximize2,
} from 'lucide-react';
import api from '../../api';
import FileBrowser from './FileBrowser';
import FileViewer from './FileViewer';
import ThemeCustomizer, { VIDEO_STICKER_WARN } from './ThemeCustomizer';
import DraggableSticker from './DraggableSticker';
import CustomFilePicker from './CustomFilePicker';
import HiddenPinModal from './HiddenPinModal';
import ChangePasswordModal from './ChangePasswordModal';
import { useBackLayer, pressEscape } from '../../backStack';
import { ThemeBackground } from './ThemeMedia';
import {
  ToastHost, DialogHost, toast, confirmDialog, promptDialog, isDialogOpen,
} from './Dialogs';
import {
  CATEGORIES, SORTS, DEFAULT_THEME, DEFAULT_BG, categoryOf, sortFiles, normalizeColors,
  isThemeMedia, isVideoMime, aspectOf,
} from './vaultUtils';
import { CATEGORY_ICON } from './icons';
import './FileVault.css';

const NARROW_QUERY = '(max-width: 760px)';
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
  const [showTheme, setShowTheme] = useState(null); // null | initial tab
  const [showPassword, setShowPassword] = useState(false);
  const [previewTheme, setPreviewTheme] = useState(null); // live draft from the customizer
  const [selectedSticker, setSelectedSticker] = useState(null);
  const [menu, setMenu] = useState(null); // { id, x, y } card menu
  const [viewSheet, setViewSheet] = useState(false); // phone: sort / view options
  const [searchOpen, setSearchOpen] = useState(false); // phone: search field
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
          setTheme({ ...DEFAULT_THEME, ...r.theme, colors: normalizeColors(r.theme.colors) });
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
  live.current = { files, filtered, selectMode, showHidden, viewerId, status, narrow };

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
  fileActions.current = {
    rename: renameFile,
    hide: toggleHidden,
    delete: deleteFile,
    background: (file) => setAsBackground(file),
    sticker: (file) => addStickers([file]),
    open: (file) => setViewerId(file.id),
  };

  const runFileAction = useCallback((file, action) => {
    const fn = fileActions.current[action];
    if (fn) fn(file);
  }, []);

  const onItemAction = useCallback((id, action, e) => {
    if (action === 'menu') {
      const r = e?.target?.closest?.('[data-action]')?.getBoundingClientRect();
      const x = e?.type === 'contextmenu' || !r ? e.clientX : r.right;
      const y = e?.type === 'contextmenu' || !r ? e.clientY : r.bottom + 6;
      setMenu({ id, x, y });
      return;
    }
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
      await api.vault.saveTheme({ colors: t.colors, background: t.background ?? null });
      setTheme((prev) => ({ ...prev, colors: t.colors, background: t.background ?? null, backgroundImage: t.background ? null : prev.backgroundImage }));
      toast('Theme saved', { type: 'success' });
      return true;
    } catch (e) {
      handleError(e, 'Could not save theme');
      return false;
    }
  }, [handleError]);

  const themeRef = useRef(theme);
  themeRef.current = theme;
  const stickersRef = useRef(stickers);
  stickersRef.current = stickers;

  const setAsBackground = useCallback(async (file) => {
    if (!isThemeMedia(file)) return;
    const t = themeRef.current;
    const prev = t.background || {};
    const video = isVideoMime(file.mimeType);
    const background = {
      ...DEFAULT_BG,
      ...prev,
      fit: video && prev.fit === 'tile' ? 'cover' : (prev.fit || DEFAULT_BG.fit),
      fileId: file.id,
      mimeType: file.mimeType,
    };
    try {
      await api.vault.saveTheme({ colors: t.colors, background });
      setTheme((p) => ({ ...p, background, backgroundImage: null }));
      toast('Background set. Fine-tune it under Theme.', { type: 'success' });
    } catch (e) {
      handleError(e, 'Could not set background');
    }
  }, [handleError]);

  const addStickers = useCallback(async (list) => {
    const media = list.filter(isThemeMedia);
    if (!media.length) return;
    let z = stickersRef.current.reduce((m, s) => Math.max(m, s.zIndex || 10), 10);
    const added = [];
    for (const [i, file] of media.entries()) {
      try {
        const ratio = await aspectOf(file);
        const width = Math.round(ratio > 1 ? 180 / ratio : 180);
        z += 1;
        const s = await api.vault.createSticker({
          fileId: file.id,
          x: 30 + ((i * 7) % 30) + Math.random() * 8,
          y: 22 + ((i * 9) % 30) + Math.random() * 8,
          width,
          height: Math.round(width * ratio),
          rotation: Math.round((Math.random() - 0.5) * 12),
          opacity: 1,
          zIndex: z,
        });
        added.push({ mimeType: file.mimeType, ...s });
      } catch (e) {
        if (e.status === 401) { onLockRef.current(); return; }
        toast(`${file.name}: ${e.message}`, { type: 'error' });
      }
    }
    if (!added.length) return;
    const all = [...stickersRef.current, ...added];
    setStickers(all);
    const videos = all.filter((s) => isVideoMime(s.mimeType)).length;
    if (videos > VIDEO_STICKER_WARN) {
      toast(`${videos} video stickers are playing. More than ${VIDEO_STICKER_WARN} can slow the vault down.`, { type: 'error' });
    } else {
      toast(added.length > 1 ? `Added ${added.length} stickers` : 'Sticker added', { type: 'success' });
    }
    if (live.current.narrow) toast('Stickers show on larger screens', { type: 'info' });
    else setSelectedSticker(added[added.length - 1].id);
  }, []);

  const updateSticker = useCallback((id, changes) => {
    setStickers((prev) => prev.map((s) => (s.id === id ? { ...s, ...changes } : s)));
    api.vault.updateSticker(id, changes).catch((e) => handleError(e, 'Could not update sticker'));
  }, [handleError]);

  const deleteSticker = useCallback((id) => {
    setStickers((prev) => prev.filter((s) => s.id !== id));
    setSelectedSticker((cur) => (cur === id ? null : cur));
    api.vault.removeSticker(id).catch((e) => handleError(e, 'Could not remove sticker'));
  }, [handleError]);

  const frontSticker = useCallback((id) => {
    const top = stickersRef.current.reduce((m, s) => Math.max(m, s.zIndex || 10), 10);
    const cur = stickersRef.current.find((s) => s.id === id);
    if (!cur || (cur.zIndex || 10) >= top && stickersRef.current.filter((s) => (s.zIndex || 10) === top).length === 1) return;
    updateSticker(id, { zIndex: top + 1 });
  }, [updateSticker]);

  const clearStickers = useCallback(() => {
    setStickers([]);
    setSelectedSticker(null);
    api.vault.clearStickers().catch((e) => handleError(e, 'Could not remove stickers'));
  }, [handleError]);

  const closeTheme = useCallback(() => setShowTheme(null), []);

  // Escape / click elsewhere deselects a sticker
  useEffect(() => {
    if (!selectedSticker) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); setSelectedSticker(null); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) {
        deleteSticker(selectedSticker);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [selectedSticker, deleteSticker]);

  // ---- lock ----
  const lock = async () => {
    try { await api.vault.lock(); } catch { /* session may already be gone */ }
    onLockRef.current();
  };

  // ---- vault-level keyboard (Ctrl+Shift+L is handled by App) ----
  const overlayOpen = !!(viewerId || pinModal || showPassword || showTheme || showPicker || showImportMenu || menu || viewSheet);
  useEffect(() => {
    if (overlayOpen) return undefined;
    const onKey = (e) => {
      if (isDialogOpen()) return;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if (e.key === 'Escape') {
        if (e.target === searchRef.current && searchRef.current.value) { setSearch(''); return; }
        if (e.target === searchRef.current) { searchRef.current.blur(); setSearchOpen(false); return; }
        if (live.current.selectMode) exitSelect();
      } else if (!typing && e.key === '/' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setSearchOpen(true);
        setTimeout(() => searchRef.current?.focus(), 0);
      } else if (!typing && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectMode(true);
        setSelectedIds(new Set(live.current.filtered.map((f) => f.id)));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [overlayOpen, exitSelect]);

  // Phone Back: close the top overlay (they all close on Escape), else leave select mode / search.
  useBackLayer(overlayOpen || selectMode || searchOpen, () => {
    if (overlayOpen) pressEscape();
    else if (selectMode) exitSelect();
    else { setSearch(''); setSearchOpen(false); }
  });

  // ---- theme → CSS variables (scoped to the vault root) ----
  const shown = previewTheme || theme;
  const rootStyle = useMemo(() => {
    const c = shown.colors || DEFAULT_THEME.colors;
    return {
      '--v-primary': c.primary,
      '--v-secondary': c.secondary,
      '--v-accent': c.accent,
      '--v-bg': c.background,
      '--v-surface-solid': c.surface,
      '--v-text': c.text,
    };
  }, [shown.colors]);
  const hasBg = !!(shown.background?.fileId || shown.backgroundImage);

  // Pointer-down on empty space deselects the active sticker.
  const onRootPointerDown = useCallback(() => setSelectedSticker(null), []);
  const onPreview = useCallback((t) => setPreviewTheme(t), []);

  const activeCat = CATEGORIES.find((c) => c.key === category);
  const menuFile = menu ? files.find((f) => f.id === menu.id) : null;
  const selectedMedia = selectedFiles.filter(isThemeMedia);
  const total = counts.all || 0;

  // ---- content area ----
  let content;
  if (loadState === 'loading') {
    content = (
      <div className="vlt-state">
        <div className="vlt-spinner" />
        <p>Opening the vault…</p>
      </div>
    );
  } else if (loadState === 'error') {
    content = (
      <div className="vlt-state">
        <span className="vlt-state-icon"><TriangleAlert /></span>
        <h3>Couldn’t open the vault</h3>
        <p>{loadError}</p>
        <button className="vlt-btn primary" onClick={() => { setLoadState('loading'); loadFiles(showHidden); }}>Try again</button>
      </div>
    );
  } else if (visibleBase.length === 0) {
    content = (
      <div className="vlt-state">
        <span className="vlt-state-icon">{showHidden ? <LockKeyhole /> : <Flame />}</span>
        <h3>{showHidden ? 'Nothing private yet' : 'Your vault awaits'}</h3>
        <p>
          {showHidden
            ? 'Hide files to keep them behind your PIN.'
            : narrow ? 'Add photos, videos or anything else from your phone.' : 'Import files, or drop them anywhere in this window.'}
        </p>
        {!showHidden && <button className="vlt-btn primary" onClick={openImport}><Plus />Import files</button>}
      </div>
    );
  } else if (filtered.length === 0) {
    content = (
      <div className="vlt-state">
        <span className="vlt-state-icon"><SearchX /></span>
        <h3>No matches</h3>
        <p>
          {search.trim() ? `Nothing named “${search.trim()}”` : 'Nothing here'}
          {category !== 'all' && ` in ${activeCat?.label.toLowerCase()}`}.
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

  const searchBox = (
    <label className={`vlt-search${searchOpen || search ? ' open' : ''}`}>
      <Search />
      <input
        ref={searchRef}
        type="search"
        placeholder={`Search ${category !== 'all' && activeCat ? activeCat.label.toLowerCase() : 'the vault'}…`}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        onBlur={() => !search && setSearchOpen(false)}
        aria-label="Search files"
        enterKeyHint="search"
      />
      {search && (
        <button className="vlt-search-clear" onClick={() => setSearch('')} aria-label="Clear search"><X /></button>
      )}
    </label>
  );

  return (
    <div
      className={`vlt-root${selectMode ? ' is-selecting' : ''}${hasBg ? ' has-bg' : ''}${showHidden ? ' is-private' : ''}`}
      style={rootStyle}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onPointerDown={selectedSticker ? onRootPointerDown : undefined}
    >
      <ThemeBackground
        background={shown.background}
        legacyImage={shown.background ? null : shown.backgroundImage}
        legacySize={theme.backgroundSize}
        legacyPosition={theme.backgroundPosition}
      />
      <div className="vlt-ambient" aria-hidden="true" />

      {/* ---------- rail (desktop) ---------- */}
      <aside className="vlt-rail">
        <div className="vlt-brand">
          <span className="vlt-brand-mark"><Flame /></span>
          <span className="vlt-brand-word">Vault</span>
        </div>
        <nav className="vlt-cats" aria-label="Categories">
          <span className="vlt-rail-label">Collection</span>
          {CATEGORIES.map((c) => {
            const Icon = CATEGORY_ICON[c.key];
            const n = counts[c.key] || 0;
            if (c.key !== 'all' && !n && category !== c.key) return null;
            return (
              <button
                key={c.key}
                className={`vlt-cat${category === c.key ? ' active' : ''}`}
                onClick={() => setCategory(c.key)}
                title={c.label}
              >
                <Icon className="vlt-cat-icon" />
                <span className="vlt-cat-label">{c.label}</span>
                <span className="vlt-cat-count">{n}</span>
              </button>
            );
          })}
        </nav>
        <div className="vlt-rail-foot">
          <button className={`vlt-side-btn${showHidden ? ' active' : ''}`} onClick={togglePrivate} title={showHidden ? 'Leave private files' : 'Private files'}>
            {showHidden ? <Eye /> : <EyeOff />}
            <span>{showHidden ? 'Leave private' : 'Private'}</span>
            {!showHidden && hiddenCount > 0 && <span className="vlt-pill">{hiddenCount}</span>}
          </button>
          <button className="vlt-side-btn" onClick={() => setShowTheme('mood')} title="Theme">
            <Palette /><span>Theme</span>
          </button>
          <button className="vlt-side-btn" onClick={() => setShowPassword(true)} title="Change vault password">
            <KeyRound /><span>Password</span>
          </button>
          <button className="vlt-side-btn lock" onClick={lock} title="Lock vault (Ctrl+Shift+L)">
            <Lock /><span>Lock</span><kbd>Ctrl ⇧ L</kbd>
          </button>
        </div>
      </aside>

      {/* ---------- main ---------- */}
      <main className="vlt-main">
        <header className="vlt-top">
          <div className="vlt-heading">
            <span className="vlt-kicker">{showHidden ? <><LockKeyhole /> Private collection</> : 'Your collection'}</span>
            <h1>{category === 'all' ? (showHidden ? 'Private' : 'Everything') : activeCat?.label}</h1>
            <span className="vlt-sub">{filtered.length === total ? `${total} ${total === 1 ? 'piece' : 'pieces'}` : `${filtered.length} of ${total}`}</span>
          </div>

          <div className="vlt-phone-brand">
            <span className="vlt-brand-word">{showHidden ? 'Private' : 'Vault'}</span>
            {showHidden && <LockKeyhole className="vlt-phone-lock" />}
          </div>

          <div className="vlt-tools">
            {searchBox}
            <button className="vlt-icon-btn vlt-phone-only" onClick={() => { setSearchOpen(true); setTimeout(() => searchRef.current?.focus(), 0); }} aria-label="Search">
              <Search />
            </button>
            <button className="vlt-icon-btn vlt-phone-only" onClick={() => setViewSheet(true)} aria-label="Sort and view">
              <ArrowUpDown />
            </button>
            <label className="vlt-sort vlt-desktop-only" title="Sort">
              <ArrowUpDown />
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort files">
                {SORTS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
            </label>
            <div className="vlt-seg vlt-desktop-only" role="group" aria-label="View">
              <button className={viewMode === 'grid' ? 'active' : ''} onClick={() => setViewMode('grid')} aria-label="Grid view" title="Grid view"><LayoutGrid /></button>
              <button className={viewMode === 'list' ? 'active' : ''} onClick={() => setViewMode('list')} aria-label="List view" title="List view"><List /></button>
            </div>
            <button
              className={`vlt-btn ghost vlt-desktop-only${selectMode ? ' active' : ''}`}
              onClick={() => (selectMode ? exitSelect() : setSelectMode(true))}
              title="Select files (Ctrl+A selects all)"
              disabled={!filtered.length && !selectMode}
            >
              <SquareCheckBig /><span>Select</span>
            </button>
            <button className="vlt-btn primary vlt-desktop-only" onClick={openImport} disabled={!!upload}>
              <Plus /><span>Import</span>
            </button>
          </div>
        </header>

        {/* category chips (phone) */}
        <div className="vlt-chips" role="tablist" aria-label="Categories">
          {CATEGORIES.map((c) => {
            const Icon = CATEGORY_ICON[c.key];
            const n = counts[c.key] || 0;
            if (c.key !== 'all' && !n && category !== c.key) return null;
            return (
              <button
                key={c.key}
                role="tab"
                aria-selected={category === c.key}
                className={`vlt-chip${category === c.key ? ' active' : ''}`}
                onClick={() => setCategory(c.key)}
              >
                <Icon />
                <span>{c.key === 'all' ? 'All' : c.label}</span>
                <span className="vlt-chip-count">{n}</span>
              </button>
            );
          })}
        </div>

        {showHidden && (
          <div className="vlt-banner">
            <LockKeyhole className="vlt-banner-icon" />
            <span className="vlt-banner-text"><strong>Private files</strong><small>Only visible with your PIN</small></span>
            <button onClick={() => setPinModal('change')}><KeyRound /><span>Change PIN</span></button>
            <button className="done" onClick={togglePrivate}>Done</button>
          </div>
        )}

        <UploadBar upload={upload} />

        {selectMode && (
          <div className="vlt-selbar" role="toolbar" aria-label="Selection">
            <button className="vlt-sel-close" onClick={exitSelect} aria-label="Cancel selection"><X /></button>
            <span className="vlt-sel-count">{selectedIds.size ? <><b>{selectedIds.size}</b> selected</> : 'Select files'}</span>
            <button className="vlt-sel-btn" onClick={selectAllVisible} disabled={!filtered.length}>
              <Check /><span>{allVisibleSelected ? 'None' : 'All'}</span>
            </button>
            {selectedMedia.length === 1 && selectedFiles.length === 1 && (
              <button className="vlt-sel-btn" onClick={() => { setAsBackground(selectedMedia[0]); exitSelect(); }} disabled={bulkBusy} title="Set as background">
                <Wallpaper /><span>Background</span>
              </button>
            )}
            {selectedMedia.length > 0 && selectedMedia.length <= 12 && (
              <button className="vlt-sel-btn" onClick={() => { addStickers(selectedMedia); exitSelect(); }} disabled={bulkBusy} title="Add as stickers">
                <Sticker /><span>{selectedMedia.length > 1 ? 'Stickers' : 'Sticker'}</span>
              </button>
            )}
            {anySelectedPublic && (
              <button className="vlt-sel-btn" onClick={() => runBulk('hide')} disabled={bulkBusy} title="Make private"><EyeOff /><span>Hide</span></button>
            )}
            {showHidden && anySelectedHidden && (
              <button className="vlt-sel-btn" onClick={() => runBulk('unhide')} disabled={bulkBusy} title="Make public"><Eye /><span>Unhide</span></button>
            )}
            <button className="vlt-sel-btn danger" onClick={() => runBulk('delete')} disabled={bulkBusy || !selectedIds.size} title="Delete">
              <Trash2 /><span>Delete</span>
            </button>
          </div>
        )}

        <div className="vlt-content">{content}</div>
      </main>

      {/* ---------- bottom tab bar (phone) ---------- */}
      {!selectMode && (
        <nav className="vlt-tabbar" aria-label="Vault">
          <button className={showHidden ? 'active' : ''} onClick={togglePrivate}>
            <span className="vlt-tab-icon">
              {showHidden ? <Eye /> : <EyeOff />}
              {!showHidden && hiddenCount > 0 && <span className="vlt-badge">{hiddenCount}</span>}
            </span>
            <span>Private</span>
          </button>
          <button onClick={() => setSelectMode(true)} disabled={!filtered.length}>
            <span className="vlt-tab-icon"><SquareCheckBig /></span>
            <span>Select</span>
          </button>
          <button className="vlt-tab-import" onClick={openImport} disabled={!!upload} aria-label="Import files">
            <span className="vlt-tab-icon"><Plus /></span>
          </button>
          <button onClick={() => setShowTheme('mood')}>
            <span className="vlt-tab-icon"><Palette /></span>
            <span>Theme</span>
          </button>
          <button onClick={lock}>
            <span className="vlt-tab-icon"><Lock /></span>
            <span>Lock</span>
          </button>
        </nav>
      )}

      {/* ---------- stickers (hidden on phones so they never cover files) ---------- */}
      {!narrow && stickers.length > 0 && (
        <div className="vlt-stickers">
          {stickers.map((s) => (
            <DraggableSticker
              key={s.id}
              sticker={s}
              selected={selectedSticker === s.id}
              onSelect={setSelectedSticker}
              onUpdate={updateSticker}
              onDelete={deleteSticker}
              onFront={frontSticker}
            />
          ))}
        </div>
      )}

      {dragOver && (
        <div className="vlt-drop" aria-hidden="true">
          <div className="vlt-drop-inner">
            <Upload />
            <strong>Drop to add to the vault</strong>
            <span>Encrypted the moment it lands</span>
          </div>
        </div>
      )}

      {menuFile && (
        <CardMenu
          file={menuFile}
          x={menu.x}
          y={menu.y}
          narrow={narrow}
          onClose={() => setMenu(null)}
          onAction={(action) => { setMenu(null); runFileAction(menuFile, action); }}
          onSelect={() => { setMenu(null); onItemAction(menuFile.id, 'select'); }}
        />
      )}

      {showImportMenu && (
        <Sheet onClose={() => setShowImportMenu(false)} title="Add to the vault">
          <button role="menuitem" className="vlt-sheet-item" onClick={() => { setShowImportMenu(false); fileInputRef.current?.click(); }}>
            <span className="vlt-sheet-icon"><Upload /></span>
            <span><strong>Upload files</strong><small>Use the system file dialog</small></span>
          </button>
          <button role="menuitem" className="vlt-sheet-item" onClick={() => { setShowImportMenu(false); setShowPicker(true); }}>
            <span className="vlt-sheet-icon"><Monitor /></span>
            <span><strong>Browse this PC</strong><small>Pick many files with previews</small></span>
          </button>
        </Sheet>
      )}

      {viewSheet && (
        <Sheet onClose={() => setViewSheet(false)} title="Sort & view">
          <div className="vlt-sheet-seg" role="group" aria-label="View">
            <button className={viewMode === 'grid' ? 'active' : ''} onClick={() => setViewMode('grid')}><LayoutGrid />Grid</button>
            <button className={viewMode === 'list' ? 'active' : ''} onClick={() => setViewMode('list')}><List />List</button>
          </div>
          {SORTS.map((o) => (
            <button key={o.key} role="menuitemradio" aria-checked={sortBy === o.key} className={`vlt-sheet-item compact${sortBy === o.key ? ' active' : ''}`} onClick={() => { setSortBy(o.key); setViewSheet(false); }}>
              <span>{o.label}</span>{sortBy === o.key && <Check />}
            </button>
          ))}
        </Sheet>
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

      {showPassword && (
        <ChangePasswordModal onClose={() => setShowPassword(false)} onSessionExpired={sessionExpired} />
      )}

      {showTheme && (
        <ThemeCustomizer
          theme={theme}
          stickers={stickers}
          isLocal={isLocal}
          hiddenUnlocked={status.hiddenUnlocked}
          stickersVisible={!narrow}
          initialTab={showTheme}
          onPreview={onPreview}
          onSave={saveTheme}
          onClose={closeTheme}
          onStickersAdd={addStickers}
          onStickerUpdate={updateSticker}
          onStickerDelete={deleteSticker}
          onStickersClear={clearStickers}
          onSessionExpired={sessionExpired}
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

// Bottom sheet on phones, centred card on desktop.
function Sheet({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <div className="vlt-sheet-overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="vlt-sheet" role="menu" aria-label={title}>
        <span className="vlt-sheet-grabber" aria-hidden="true" />
        {title && <h3 className="vlt-sheet-title">{title}</h3>}
        {children}
        <button className="vlt-sheet-cancel" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}

// Context menu for a card: popover at the pointer on desktop, bottom sheet on phones.
function CardMenu({ file, x, y, narrow, onClose, onAction, onSelect }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: x, top: y, ready: false });
  const media = isThemeMedia(file);

  useEffect(() => {
    if (narrow || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(x - (x > window.innerWidth / 2 ? r.width : 0), window.innerWidth - r.width - 8));
    const top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8));
    setPos({ left, top, ready: true });
  }, [x, y, narrow]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onClose);
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', onClose); };
  }, [onClose]);

  const items = (
    <>
      <button role="menuitem" onClick={() => onAction('open')}><Maximize2 />Open</button>
      {media && <button role="menuitem" onClick={() => onAction('background')}><Wallpaper />Set as background</button>}
      {media && <button role="menuitem" onClick={() => onAction('sticker')}><Sticker />Add as sticker</button>}
      <span className="vlt-menu-sep" />
      <a role="menuitem" href={api.vault.contentUrl(file.id, { download: true })} download={file.name} onClick={onClose}><Download />Download</a>
      <button role="menuitem" onClick={() => onAction('rename')}><Pencil />Rename</button>
      <button role="menuitem" onClick={() => onAction('hide')}>{file.hidden ? <Eye /> : <EyeOff />}{file.hidden ? 'Make public' : 'Make private'}</button>
      <button role="menuitem" onClick={onSelect}><SquareCheckBig />Select</button>
      <span className="vlt-menu-sep" />
      <button role="menuitem" className="danger" onClick={() => onAction('delete')}><Trash2 />Delete</button>
    </>
  );

  return (
    <div className="vlt-menu-overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()} onContextMenu={(e) => { e.preventDefault(); onClose(); }}>
      <div
        ref={ref}
        className={`vlt-menu${narrow ? ' as-sheet' : ''}`}
        role="menu"
        aria-label={file.name}
        style={narrow ? undefined : { left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden' }}
      >
        <div className="vlt-menu-title" title={file.name}>{file.name}</div>
        {items}
      </div>
    </div>
  );
}

export default FileVault;

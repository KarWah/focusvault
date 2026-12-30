// Shared helpers for the vault UI (no React here).

// Icons for these live in icons.js (lucide components), keyed by `key`.
export const CATEGORIES = [
  { key: 'all', label: 'Everything' },
  { key: 'images', label: 'Photos' },
  { key: 'gifs', label: 'GIFs' },
  { key: 'videos', label: 'Videos' },
  { key: 'audio', label: 'Audio' },
  { key: 'docs', label: 'Documents' },
  { key: 'other', label: 'Other' },
];

export const SORTS = [
  { key: 'date-desc', label: 'Newest first' },
  { key: 'date-asc', label: 'Oldest first' },
  { key: 'name-asc', label: 'Name A–Z' },
  { key: 'name-desc', label: 'Name Z–A' },
  { key: 'size-desc', label: 'Largest first' },
  { key: 'size-asc', label: 'Smallest first' },
];

const TEXT_EXT = new Set([
  'txt', 'md', 'markdown', 'log', 'csv', 'tsv', 'json', 'xml', 'yml', 'yaml', 'ini', 'cfg', 'conf',
  'toml', 'js', 'jsx', 'ts', 'tsx', 'css', 'html', 'htm', 'py', 'sh', 'rs', 'go', 'c', 'h', 'cpp',
  'java', 'sql', 'srt', 'vtt',
]);
const DOC_EXT = new Set(['pdf', 'doc', 'docx', 'odt', 'rtf', 'epub', 'xls', 'xlsx', 'ods', 'ppt', 'pptx', 'odp']);
const IMG_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'avif', 'bmp', 'svg', 'heic', 'heif']);
const VID_EXT = new Set(['mp4', 'm4v', 'mov', 'avi', 'mkv', 'webm', 'ogv']);
const AUD_EXT = new Set(['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'oga', 'opus', 'weba']);

export const extOf = (name = '') => {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
};

// Viewer/preview kind: image | gif | video | audio | pdf | text | other
export function kindOf(file) {
  const mime = (file.mimeType || '').toLowerCase();
  const ext = extOf(file.name);
  if (mime === 'image/gif' || ext === 'gif') return 'gif';
  if (mime.startsWith('image/') || IMG_EXT.has(ext)) return 'image';
  if (mime.startsWith('video/') || VID_EXT.has(ext)) return 'video';
  if (mime.startsWith('audio/') || AUD_EXT.has(ext)) return 'audio';
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (
    mime.startsWith('text/') || TEXT_EXT.has(ext) ||
    mime === 'application/json' || mime === 'application/xml' || mime === 'application/javascript'
  ) return 'text';
  return 'other';
}

export function categoryOf(file) {
  const k = kindOf(file);
  if (k === 'image') return 'images';
  if (k === 'gif') return 'gifs';
  if (k === 'video') return 'videos';
  if (k === 'audio') return 'audio';
  if (k === 'pdf' || k === 'text' || DOC_EXT.has(extOf(file.name))) return 'docs';
  return 'other';
}

// Image/GIF/video files can be used as theme stickers / background.
export const isThemeMedia = (file) => {
  const k = kindOf(file);
  return k === 'image' || k === 'gif' || k === 'video';
};
export const isVideoMime = (mime) => (mime || '').toLowerCase().startsWith('video/');

export function typeLabel(file) {
  const ext = extOf(file.name);
  if (ext) return ext.toUpperCase();
  const sub = (file.mimeType || '').split('/')[1];
  return sub ? sub.toUpperCase().slice(0, 6) : 'FILE';
}

export function formatSize(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const v = bytes / Math.pow(1024, i);
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

export function sortFiles(list, sortBy) {
  const arr = list.slice();
  const t = (f) => Date.parse(f.createdAt) || 0;
  switch (sortBy) {
    case 'name-asc': return arr.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    case 'name-desc': return arr.sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true, sensitivity: 'base' }));
    case 'date-asc': return arr.sort((a, b) => t(a) - t(b));
    case 'size-desc': return arr.sort((a, b) => b.size - a.size);
    case 'size-asc': return arr.sort((a, b) => a.size - b.size);
    case 'date-desc':
    default: return arr.sort((a, b) => t(b) - t(a));
  }
}

// Default vault palette. `colors` keys are what the server stores.
export const DEFAULT_COLORS = {
  primary: '#e11d48',
  secondary: '#9f1239',
  accent: '#f472b6',
  background: '#0a0609',
  surface: '#160b12',
  text: '#f5e6ec',
};

// The server (and older versions of this UI) defaulted to this palette; treat it as "never customised".
const LEGACY_DEFAULT = ['#7c3aed', '#4f46e5', '#ec4899', '#1a1b26', '#24283b', '#c0caf5'];
export function normalizeColors(colors) {
  const c = { ...DEFAULT_COLORS, ...(colors || {}) };
  const vals = ['primary', 'secondary', 'accent', 'background', 'surface', 'text'].map((k) => (c[k] || '').toLowerCase());
  if (vals.every((v, i) => v === LEGACY_DEFAULT[i])) return { ...DEFAULT_COLORS };
  return c;
}

// Curated accent moods (primary / secondary / accent). Background etc. stay as they are.
export const PRESETS = [
  { key: 'crimson', label: 'Crimson', primary: '#e11d48', secondary: '#9f1239', accent: '#f472b6' },
  { key: 'rouge', label: 'Rouge', primary: '#be123c', secondary: '#9f1239', accent: '#fb7185' },
  { key: 'magenta', label: 'Magenta', primary: '#db2777', secondary: '#c026d3', accent: '#f0abfc' },
  { key: 'velvet', label: 'Velvet', primary: '#a21caf', secondary: '#7e22ce', accent: '#e879f9' },
  { key: 'rosegold', label: 'Rose gold', primary: '#d9777f', secondary: '#b45f5f', accent: '#e8b4a0' },
  { key: 'ember', label: 'Ember', primary: '#ea580c', secondary: '#dc2626', accent: '#fdba74' },
  { key: 'noir', label: 'Noir', primary: '#9f8a96', secondary: '#6b5563', accent: '#e8d5df' },
];

export const DEFAULT_BG = { fit: 'cover', position: 'center center', dim: 0.35, blur: 0 };

export const DEFAULT_THEME = {
  colors: DEFAULT_COLORS,
  background: null,
  backgroundImage: null,
};

// Natural aspect ratio (h / w) of a file, from its thumbnail. Resolves 1 if unknown.
export function aspectOf(file) {
  return new Promise((resolve) => {
    if (!file?.hasThumb) { resolve(1); return; }
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const r = img.naturalWidth ? img.naturalHeight / img.naturalWidth : 1;
      img.src = '';
      resolve(Math.max(0.2, Math.min(5, r || 1)));
    };
    img.onerror = () => resolve(1);
    img.src = `/api/vault/files/${file.id}/thumb`;
  });
}

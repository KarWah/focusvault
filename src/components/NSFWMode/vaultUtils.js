// Shared helpers for the vault UI (no React here).

export const CATEGORIES = [
  { key: 'all', label: 'All', icon: '🗂️' },
  { key: 'images', label: 'Images', icon: '🖼️' },
  { key: 'gifs', label: 'GIFs', icon: '👾' },
  { key: 'videos', label: 'Videos', icon: '🎬' },
  { key: 'audio', label: 'Audio', icon: '🎵' },
  { key: 'docs', label: 'Docs', icon: '📝' },
  { key: 'other', label: 'Other', icon: '📦' },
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

const KIND_ICON = { image: '🖼️', gif: '👾', video: '🎬', audio: '🎵', pdf: '📕', text: '📄', other: '📦' };
export const iconOf = (file) => KIND_ICON[kindOf(file)] || '📦';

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

export const DEFAULT_THEME = {
  colors: {
    primary: '#7c3aed',
    secondary: '#4f46e5',
    accent: '#ec4899',
    background: '#1a1b26',
    surface: '#24283b',
    text: '#c0caf5',
  },
  backgroundImage: null,
  backgroundSize: 'cover',
  backgroundPosition: 'center center',
};

// Downscale an image File to a compact data URL so the persisted theme stays small.
// GIFs under `keepGifBytes` are kept as-is (to preserve animation).
export async function imageFileToDataUrl(file, maxDim, { keepGifBytes = 1.5 * 1024 * 1024, alpha = false } = {}) {
  if (file.type === 'image/gif' && file.size <= keepGifBytes) {
    return readAsDataUrl(file);
  }
  let source;
  let w;
  let h;
  if (typeof createImageBitmap === 'function') {
    source = await createImageBitmap(file);
    w = source.width;
    h = source.height;
  } else {
    const url = URL.createObjectURL(file);
    try {
      source = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Not a readable image'));
        img.src = url;
      });
      w = source.naturalWidth;
      h = source.naturalHeight;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(source, 0, 0, cw, ch);
  if (source.close) source.close();
  let out = canvas.toDataURL('image/webp', 0.85);
  if (!out.startsWith('data:image/webp')) {
    out = alpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.85);
  }
  canvas.width = 0;
  canvas.height = 0;
  return out;
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error || new Error('Read failed'));
    r.readAsDataURL(file);
  });
}

// MIME detection and thumbnail generation (ffmpeg as a short-lived child process, so its
// memory is returned to the OS as soon as each thumbnail is done).
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const MIME = {
  // images
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
  bmp: 'image/bmp', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff',
  svg: 'image/svg+xml', ico: 'image/x-icon',
  // video
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mov: 'video/quicktime',
  avi: 'video/x-msvideo', wmv: 'video/x-ms-wmv', flv: 'video/x-flv', '3gp': 'video/3gpp', ts: 'video/mp2t', ogv: 'video/ogg',
  // audio
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg',
  oga: 'audio/ogg', opus: 'audio/opus', weba: 'audio/webm',
  // docs
  pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json',
  log: 'text/plain', html: 'text/html', htm: 'text/html', xml: 'application/xml',
  zip: 'application/zip', '7z': 'application/x-7z-compressed', rar: 'application/vnd.rar', tar: 'application/x-tar',
  gz: 'application/gzip', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

function mimeFromName(name) {
  const ext = path.extname(name || '').slice(1).toLowerCase();
  return MIME[ext] || 'application/octet-stream';
}

// Types that would execute script if rendered inline from our origin are served as text.
const ACTIVE = /^(text\/html|application\/xhtml|image\/svg|application\/xml|text\/xml|application\/javascript|text\/javascript)/;
function inlineContentType(mime) {
  if (ACTIVE.test(mime)) return 'text/plain; charset=utf-8';
  if (mime.startsWith('text/') || mime === 'application/json') return `${mime}; charset=utf-8`;
  return mime;
}

let ffmpegBin = 'ffmpeg';
for (const candidate of ['/usr/bin/ffmpeg', (() => { try { return require('ffmpeg-static'); } catch { return null; } })()]) {
  if (candidate && fs.existsSync(candidate)) { ffmpegBin = candidate; break; }
}

const MAX_THUMB = 2 * 1024 * 1024;

function runFfmpeg(args, timeoutMs = 20000) {
  return new Promise((resolve) => {
    const p = spawn(ffmpegBin, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], { stdio: ['ignore', 'pipe', 'ignore'] });
    const parts = [];
    let size = 0;
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.stdout.on('data', (d) => {
      size += d.length;
      if (size > MAX_THUMB) p.kill('SIGKILL'); else parts.push(d);
    });
    p.on('error', () => { clearTimeout(timer); resolve(null); });
    p.on('close', (code) => {
      clearTimeout(timer);
      resolve(code === 0 && size > 0 && size <= MAX_THUMB ? Buffer.concat(parts) : null);
    });
  });
}

const JPEG_OUT = ['-frames:v', '1', '-f', 'image2', '-c:v', 'mjpeg', '-q:v', '5', 'pipe:1'];

// Returns { buffer, mime } or null.
async function makeThumbnail(srcPath, mimeType, width = 360) {
  const scale = `scale='min(${width},iw)':-2`;
  if (mimeType === 'image/gif') {
    const gif = await runFfmpeg(['-i', srcPath, '-t', '6', '-vf',
      `fps=12,scale='min(240,iw)':-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse`,
      '-loop', '0', '-f', 'gif', 'pipe:1']);
    if (gif && gif.length <= 1.5 * 1024 * 1024) return { buffer: gif, mime: 'image/gif' };
  }
  if (mimeType.startsWith('image/')) {
    const buf = await runFfmpeg(['-i', srcPath, '-vf', scale, ...JPEG_OUT]);
    return buf ? { buffer: buf, mime: 'image/jpeg' } : null;
  }
  if (mimeType.startsWith('video/')) {
    const buf = await runFfmpeg(['-ss', '1', '-i', srcPath, '-vf', scale, ...JPEG_OUT])
      || await runFfmpeg(['-i', srcPath, '-vf', scale, ...JPEG_OUT]);
    return buf ? { buffer: buf, mime: 'image/jpeg' } : null;
  }
  if (mimeType.startsWith('audio/')) {
    // embedded cover art, if any
    const buf = await runFfmpeg(['-i', srcPath, '-an', '-vf', scale, ...JPEG_OUT], 10000);
    return buf ? { buffer: buf, mime: 'image/jpeg' } : null;
  }
  return null;
}

module.exports = { mimeFromName, inlineContentType, makeThumbnail };

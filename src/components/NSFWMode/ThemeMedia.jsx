// Renders a theme medium (sticker / background): image or GIF -> <img>, video -> muted looping <video>.
// All theme videos pause while the page is hidden or while something (e.g. the viewer) asks for it.
import React, { memo, useEffect, useRef, useSyncExternalStore } from 'react';
import api from '../../api';
import { isVideoMime } from './vaultUtils';

let pausedBy = 0; // counter of open "pausers" (viewer etc.)
let hidden = typeof document !== 'undefined' ? document.hidden : false;
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { hidden = document.hidden; emit(); });
}
const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
const isPaused = () => hidden || pausedBy > 0;

/** Call while something heavy is on screen; returns a release function. */
export function pauseThemeMedia() {
  pausedBy += 1;
  emit();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    pausedBy = Math.max(0, pausedBy - 1);
    emit();
  };
}

export const mediaSrc = ({ fileId, imageData }) => (fileId ? api.vault.contentUrl(fileId) : imageData || '');

const ThemeMedia = ({ fileId, mimeType, imageData, className, style, fit = 'contain', position, onLoad }) => {
  const paused = useSyncExternalStore(subscribe, isPaused);
  const ref = useRef(null);
  const video = fileId && isVideoMime(mimeType);
  const src = mediaSrc({ fileId, imageData });

  useEffect(() => {
    const v = ref.current;
    if (!video || !v) return;
    if (paused) v.pause();
    else v.play().catch(() => {});
  }, [paused, video, src]);

  if (!src) return null;
  const s = { objectFit: fit, objectPosition: position, ...style };
  if (video) {
    return (
      <video
        ref={ref}
        className={className}
        style={s}
        src={src}
        autoPlay={!paused}
        muted
        loop
        playsInline
        disablePictureInPicture
        preload="auto"
        onLoadedMetadata={onLoad}
        aria-hidden="true"
      />
    );
  }
  return <img className={className} style={s} src={src} alt="" draggable={false} decoding="async" onLoad={onLoad} />;
};

export default memo(ThemeMedia);

/**
 * Full-bleed background layer.
 * background: { fileId, mimeType, fit, position, dim, blur } | null; legacyImage: dataURL (old themes).
 */
export const ThemeBackground = memo(function ThemeBackground({ background, legacyImage, legacySize, legacyPosition, className = 'vlt-bg' }) {
  if (!background?.fileId && !legacyImage) return null;
  let media;
  let dim = 0.35;
  let blur = 0;
  if (background?.fileId) {
    const fit = background.fit || 'cover';
    const position = background.position || 'center center';
    dim = Number.isFinite(background.dim) ? background.dim : 0.35;
    blur = Number.isFinite(background.blur) ? background.blur : 0;
    if (isVideoMime(background.mimeType)) {
      media = (
        <ThemeMedia
          className="vlt-bg-media"
          fileId={background.fileId}
          mimeType={background.mimeType}
          fit={fit === 'tile' ? 'cover' : fit}
          position={position}
        />
      );
    } else {
      const url = api.vault.contentUrl(background.fileId);
      media = (
        <div
          className="vlt-bg-media"
          style={{
            backgroundImage: `url("${url}")`,
            backgroundSize: fit === 'tile' ? 'auto' : fit,
            backgroundRepeat: fit === 'tile' ? 'repeat' : 'no-repeat',
            backgroundPosition: position,
          }}
        />
      );
    }
  } else {
    media = (
      <div
        className="vlt-bg-media"
        style={{
          backgroundImage: `url("${legacyImage}")`,
          backgroundSize: legacySize || 'cover',
          backgroundRepeat: 'no-repeat',
          backgroundPosition: legacyPosition || 'center center',
        }}
      />
    );
  }
  return (
    <div className={className} aria-hidden="true" style={{ '--bg-dim': dim, '--bg-blur': `${blur}px` }}>
      <div className={`vlt-bg-inner${blur ? ' blurred' : ''}`}>{media}</div>
      <div className="vlt-bg-dim" />
    </div>
  );
});

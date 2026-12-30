import React, { memo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { Check, Ellipsis, Lock, Play } from 'lucide-react';
import api from '../../api';
import { formatSize, kindOf, typeLabel } from './vaultUtils';
import { iconFor } from './icons';
import './FileBrowser.css';

const LONG_PRESS_MS = 500;

const fmtDate = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !isNaN(d) ? format(d, 'd MMM yyyy') : '–';
};

// One card. Has no callbacks: clicks are handled by event delegation on the grid,
// so changing the selection only re-renders the cards whose `selected` flag changed.
const FileCard = memo(function FileCard({ file, list, selectMode, selected, showHiddenBadge }) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const kind = kindOf(file);
  const showThumb = file.hasThumb && !thumbFailed;
  const Icon = iconFor(file);

  return (
    <div
      className={`fb-card fb-k-${kind}${selected ? ' selected' : ''}${showThumb ? ' has-thumb' : ' no-thumb'}`}
      data-id={file.id}
      role="button"
      tabIndex={0}
      aria-pressed={selectMode ? selected : undefined}
      aria-label={file.name}
    >
      <div className="fb-thumb">
        {showThumb ? (
          <img
            src={api.vault.thumbUrl(file.id)}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setThumbFailed(true)}
          />
        ) : (
          <span className="fb-icon" aria-hidden="true"><Icon strokeWidth={1.4} /></span>
        )}
        {!list && kind === 'video' && <span className="fb-tag fb-tag-play" aria-hidden="true"><Play fill="currentColor" strokeWidth={0} /></span>}
        {!list && kind === 'gif' && <span className="fb-tag">GIF</span>}
        {file.hidden && showHiddenBadge && <span className="fb-private" title="Private"><Lock strokeWidth={2.2} /></span>}
        <span
          className="fb-check"
          data-action="select"
          role="checkbox"
          aria-checked={selected}
          aria-label={selected ? 'Deselect' : 'Select'}
        >
          <Check strokeWidth={3} />
        </span>
      </div>

      <div className="fb-info">
        <div className="fb-name">{file.name}</div>
        {list ? (
          <>
            <div className="fb-col fb-type">{typeLabel(file)}</div>
            <div className="fb-col fb-size">{formatSize(file.size)}</div>
            <div className="fb-col fb-date">{fmtDate(file.createdAt)}</div>
          </>
        ) : (
          <div className="fb-meta">{typeLabel(file)} · {formatSize(file.size)}</div>
        )}
      </div>

      {!selectMode && (
        <button className="fb-more" data-action="menu" aria-label="More actions" title="More actions">
          <Ellipsis />
        </button>
      )}
    </div>
  );
});

/**
 * Props:
 *  files, viewMode ('grid'|'list'), selectMode, selectedIds (Set), showHiddenBadge
 *  onItemClick(id, event), onItemAction(id, action, event), onLongPress(id)
 *  action 'menu' is also sent on right-click (event has clientX/clientY).
 */
const FileBrowser = ({
  files, viewMode, selectMode, selectedIds, showHiddenBadge,
  onItemClick, onItemAction, onLongPress,
}) => {
  const press = useRef(null); // { id, x, y, timer }
  const suppressClick = useRef(false);
  const list = viewMode === 'list';

  const cancelPress = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };

  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' || e.button > 0) return;
    const card = e.target.closest('[data-id]');
    if (!card || e.target.closest('[data-action]')) return;
    const id = card.dataset.id;
    cancelPress();
    press.current = {
      id,
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        suppressClick.current = true;
        press.current = null;
        if (navigator.vibrate) navigator.vibrate(15);
        onLongPress(id);
      }, LONG_PRESS_MS),
    };
  };

  const onPointerMove = (e) => {
    const p = press.current;
    if (p && (Math.abs(e.clientX - p.x) > 10 || Math.abs(e.clientY - p.y) > 10)) cancelPress();
  };

  const onClick = (e) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    const card = e.target.closest('[data-id]');
    if (!card) return;
    const actionEl = e.target.closest('[data-action]');
    if (actionEl) {
      e.stopPropagation();
      onItemAction(card.dataset.id, actionEl.dataset.action, e);
      return;
    }
    onItemClick(card.dataset.id, e);
  };

  const onKeyDown = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (e.target.matches('[data-id]')) {
      e.preventDefault();
      onItemClick(e.target.dataset.id, e);
    }
  };

  const onContextMenu = (e) => {
    // Long-press on touch otherwise opens the native image menu.
    if (press.current || suppressClick.current) { e.preventDefault(); return; }
    const card = e.target.closest('[data-id]');
    if (!card || selectMode) return;
    e.preventDefault();
    onItemAction(card.dataset.id, 'menu', e);
  };

  return (
    <div
      className={`fb ${list ? 'fb-list' : 'fb-grid'}${selectMode ? ' is-selecting' : ''}`}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={cancelPress}
      onPointerCancel={cancelPress}
      onContextMenu={onContextMenu}
    >
      {list && (
        <div className="fb-list-header" aria-hidden="true">
          <span className="fb-thumb-spacer" />
          <div className="fb-info">
            <span className="fb-name">Name</span>
            <span className="fb-col fb-type">Type</span>
            <span className="fb-col fb-size">Size</span>
            <span className="fb-col fb-date">Added</span>
          </div>
          <span className="fb-more-spacer" />
        </div>
      )}
      {files.map((file) => (
        <FileCard
          key={file.id}
          file={file}
          list={list}
          selectMode={selectMode}
          selected={selectedIds.has(file.id)}
          showHiddenBadge={showHiddenBadge}
        />
      ))}
    </div>
  );
};

export default memo(FileBrowser);

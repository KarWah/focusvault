import React, { memo, useEffect, useRef, useState } from 'react';
import { BringToFront, RotateCw, Trash2, Droplets } from 'lucide-react';
import ThemeMedia from './ThemeMedia';
import './DraggableSticker.css';

const MIN = 40;
const MAX = 900;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * A sticker floating over the vault. Pointer events → mouse, touch and pen.
 * Geometry: x/y = top-left in % of the layer, width/height in px, rotation in degrees.
 * While interacting the geometry is local state; onUpdate(id, changes) fires once on release.
 * Props: sticker, selected, onSelect(id), onUpdate(id, changes), onDelete(id), onFront(id)
 */
const DraggableSticker = ({ sticker, selected, onSelect, onUpdate, onDelete, onFront }) => {
  const [live, setLive] = useState(null);
  const [opacity, setOpacity] = useState(null); // local while dragging the slider
  const ref = useRef(null);
  const op = useRef(null);
  const opacityTimer = useRef(null);

  useEffect(() => () => clearTimeout(opacityTimer.current), []);

  const base = {
    x: sticker.x ?? 20,
    y: sticker.y ?? 20,
    width: sticker.width || 150,
    height: sticker.height || 150,
    rotation: sticker.rotation || 0,
  };
  const cur = live || base;
  const alpha = opacity ?? (sticker.opacity ?? 1);

  const begin = (e, kind) => {
    if (e.button > 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (!selected) onSelect(sticker.id);
    const el = ref.current;
    const layer = el.parentElement.getBoundingClientRect();
    const rect = el.getBoundingClientRect(); // outer (unrotated) box
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    e.currentTarget.setPointerCapture(e.pointerId);
    op.current = {
      kind,
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      layer,
      cx,
      cy,
      startDist: Math.hypot(e.clientX - cx, e.clientY - cy) || 1,
      startAngle: Math.atan2(e.clientY - cy, e.clientX - cx),
      start: base,
      moved: false,
    };
    setLive(base);
  };

  const onPointerMove = (e) => {
    const o = op.current;
    if (!o || e.pointerId !== o.id) return;
    if (Math.abs(e.clientX - o.startX) + Math.abs(e.clientY - o.startY) > 3) o.moved = true;
    const { layer, start } = o;
    if (o.kind === 'drag') {
      const dx = ((e.clientX - o.startX) / layer.width) * 100;
      const dy = ((e.clientY - o.startY) / layer.height) * 100;
      const maxX = 100 - (start.width / layer.width) * 100 * 0.25;
      const maxY = 100 - (start.height / layer.height) * 100 * 0.25;
      const minX = -(start.width / layer.width) * 100 * 0.75;
      const minY = -(start.height / layer.height) * 100 * 0.75;
      setLive({ ...start, x: clamp(start.x + dx, minX, maxX), y: clamp(start.y + dy, minY, maxY) });
    } else if (o.kind === 'resize') {
      const ratio = start.height / start.width || 1;
      const k = Math.hypot(e.clientX - o.cx, e.clientY - o.cy) / o.startDist;
      const width = Math.round(clamp(start.width * k, MIN, MAX));
      const height = Math.round(width * ratio);
      // keep the centre in place
      const x = start.x + (((start.width - width) / 2) / layer.width) * 100;
      const y = start.y + (((start.height - height) / 2) / layer.height) * 100;
      setLive({ ...start, width, height, x, y });
    } else if (o.kind === 'rotate') {
      const a = Math.atan2(e.clientY - o.cy, e.clientX - o.cx);
      let rot = start.rotation + ((a - o.startAngle) * 180) / Math.PI;
      rot = ((rot % 360) + 540) % 360 - 180; // -180..180
      const snap = Math.round(rot / 45) * 45;
      if (!e.shiftKey && Math.abs(rot - snap) < 4) rot = snap;
      setLive({ ...start, rotation: Math.round(rot * 10) / 10 });
    }
  };

  const end = (e) => {
    const o = op.current;
    if (!o || e.pointerId !== o.id) return;
    op.current = null;
    const final = live;
    setLive(null);
    if (!o.moved || !final) return;
    if (o.kind === 'drag') onUpdate(sticker.id, { x: final.x, y: final.y });
    else if (o.kind === 'resize') onUpdate(sticker.id, { x: final.x, y: final.y, width: final.width, height: final.height });
    else onUpdate(sticker.id, { rotation: final.rotation });
  };

  const changeOpacity = (v) => {
    setOpacity(v);
    clearTimeout(opacityTimer.current);
    opacityTimer.current = setTimeout(() => {
      onUpdate(sticker.id, { opacity: v });
      setOpacity(null);
    }, 350);
  };

  // Keep the toolbar clear of the rotated box.
  const rad = (cur.rotation * Math.PI) / 180;
  const boxH = Math.abs(cur.width * Math.sin(rad)) + Math.abs(cur.height * Math.cos(rad));
  const toolbarOffset = Math.max(0, (boxH - cur.height) / 2) + 14;
  const handlers = { onPointerMove, onPointerUp: end, onPointerCancel: end };

  return (
    <div
      ref={ref}
      className={`stk${live ? ' is-live' : ''}${selected ? ' is-selected' : ''}`}
      style={{
        left: `${cur.x}%`,
        top: `${cur.y}%`,
        width: `${cur.width}px`,
        height: `${cur.height}px`,
        zIndex: sticker.zIndex || 10,
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="stk-body"
        style={{ transform: cur.rotation ? `rotate(${cur.rotation}deg)` : undefined }}
        onPointerDown={(e) => begin(e, 'drag')}
        {...handlers}
      >
        <ThemeMedia
          className="stk-media"
          fileId={sticker.fileId}
          mimeType={sticker.mimeType}
          imageData={sticker.imageData}
          style={{ opacity: alpha }}
        />
        <span className="stk-frame" aria-hidden="true" />
        <span className="stk-rotate" onPointerDown={(e) => begin(e, 'rotate')} {...handlers} title="Rotate (Shift: no snapping)">
          <RotateCw />
        </span>
        <span className="stk-resize" onPointerDown={(e) => begin(e, 'resize')} {...handlers} title="Resize" />
      </div>

      {selected && !live && (
        <div className="stk-toolbar" style={{ top: `calc(100% + ${toolbarOffset}px)` }}>
          <label className="stk-opacity" title="Opacity">
            <Droplets />
            <input
              type="range"
              min="0.1"
              max="1"
              step="0.05"
              value={alpha}
              onChange={(e) => changeOpacity(Number(e.target.value))}
              aria-label="Sticker opacity"
            />
          </label>
          <button onClick={() => onFront(sticker.id)} title="Bring to front" aria-label="Bring to front"><BringToFront /></button>
          <button className="danger" onClick={() => onDelete(sticker.id)} title="Remove sticker" aria-label="Remove sticker"><Trash2 /></button>
        </div>
      )}
    </div>
  );
};

export default memo(DraggableSticker);

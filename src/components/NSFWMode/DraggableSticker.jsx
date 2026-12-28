import React, { memo, useRef, useState } from 'react';
import './DraggableSticker.css';

const MIN = 30;
const MAX = 400;

/**
 * A sticker on the vault background. Pointer events → works with mouse, touch and pen.
 * Position/size are tracked locally while dragging; onUpdate(id, changes) fires once on release.
 */
const DraggableSticker = ({ sticker, onUpdate, onDelete }) => {
  const [live, setLive] = useState(null); // {x,y,width,height} while interacting
  const [active, setActive] = useState(false); // controls visible (tap on touch, hover on mouse)
  const ref = useRef(null);
  const op = useRef(null);

  const cur = live || sticker;

  const begin = (e, kind) => {
    if (e.button > 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = ref.current;
    const parent = el.parentElement.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    el.setPointerCapture(e.pointerId);
    op.current = {
      kind,
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      offX: e.clientX - rect.left,
      offY: e.clientY - rect.top,
      parent,
      start: { x: sticker.x, y: sticker.y, width: sticker.width, height: sticker.height },
      moved: false,
    };
    setLive(op.current.start);
  };

  const onPointerMove = (e) => {
    const o = op.current;
    if (!o || e.pointerId !== o.id) return;
    if (Math.abs(e.clientX - o.startX) + Math.abs(e.clientY - o.startY) > 3) o.moved = true;
    const { parent, start } = o;
    if (o.kind === 'drag') {
      const maxX = 100 - (start.width / parent.width) * 100;
      const maxY = 100 - (start.height / parent.height) * 100;
      const x = ((e.clientX - parent.left - o.offX) / parent.width) * 100;
      const y = ((e.clientY - parent.top - o.offY) / parent.height) * 100;
      setLive({ ...start, x: Math.max(0, Math.min(maxX, x)), y: Math.max(0, Math.min(maxY, y)) });
    } else {
      const ratio = start.height / start.width || 1;
      const width = Math.max(MIN, Math.min(MAX, start.width + (e.clientX - o.startX)));
      setLive({ ...start, width: Math.round(width), height: Math.round(width * ratio) });
    }
  };

  const end = (e) => {
    const o = op.current;
    if (!o || e.pointerId !== o.id) return;
    op.current = null;
    const final = live;
    setLive(null);
    if (o.moved && final) {
      const changes = o.kind === 'drag'
        ? { x: final.x, y: final.y }
        : { width: final.width, height: final.height };
      onUpdate(sticker.id, changes);
    } else if (e.pointerType !== 'mouse') {
      setActive((a) => !a); // tap toggles controls on touch/pen
    }
  };

  return (
    <div
      ref={ref}
      className={`sticker${live ? ' dragging' : ''}${active ? ' active' : ''}`}
      style={{
        left: `${cur.x}%`,
        top: `${cur.y}%`,
        width: `${cur.width}px`,
        height: `${cur.height}px`,
        zIndex: sticker.zIndex,
      }}
      onPointerDown={(e) => begin(e, 'drag')}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setActive(true)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && !op.current && setActive(false)}
    >
      <img src={sticker.imageData} alt="" draggable={false} />
      <button
        className="sticker-delete"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); onDelete(sticker.id); }}
        aria-label="Remove sticker"
      >×</button>
      <div
        className="sticker-resize"
        onPointerDown={(e) => begin(e, 'resize')}
        aria-label="Resize sticker"
      />
    </div>
  );
};

export default memo(DraggableSticker);

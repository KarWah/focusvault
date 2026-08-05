import React, { useState, useRef, useEffect } from 'react';
import './DraggableSticker.css';

const DraggableSticker = ({ sticker, onUpdate, onDelete }) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const stickerRef = useRef(null);
  const dragOffset = useRef({ x: 0, y: 0 });

  const handleMouseDown = (e) => {
    if (e.target.classList.contains('sticker-resize-handle')) return;

    e.preventDefault();
    setIsDragging(true);

    const rect = stickerRef.current.getBoundingClientRect();
    dragOffset.current = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  };

  const handleResizeStart = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsResizing(true);
  };

  useEffect(() => {
    const handleMouseMove = (e) => {
      if (isDragging) {
        const parent = stickerRef.current.parentElement;
        const parentRect = parent.getBoundingClientRect();

        const x = ((e.clientX - parentRect.left - dragOffset.current.x) / parentRect.width) * 100;
        const y = ((e.clientY - parentRect.top - dragOffset.current.y) / parentRect.height) * 100;

        // Clamp values to keep sticker within bounds
        const clampedX = Math.max(0, Math.min(100 - (sticker.width / parentRect.width * 100), x));
        const clampedY = Math.max(0, Math.min(100 - (sticker.height / parentRect.height * 100), y));

        onUpdate(sticker.id, { x: clampedX, y: clampedY });
      }

      if (isResizing) {
        const parent = stickerRef.current.parentElement;
        const parentRect = parent.getBoundingClientRect();
        const stickerRect = stickerRef.current.getBoundingClientRect();

        const newWidth = e.clientX - stickerRect.left;
        const newHeight = e.clientY - stickerRect.top;

        // Min/max size constraints
        const width = Math.max(30, Math.min(300, newWidth));
        const height = Math.max(30, Math.min(300, newHeight));

        onUpdate(sticker.id, { width, height });
      }
    };

    const handleMouseUp = () => {
      setIsDragging(false);
      setIsResizing(false);
    };

    if (isDragging || isResizing) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, isResizing, sticker, onUpdate]);

  return (
    <div
      ref={stickerRef}
      className={`draggable-sticker ${isDragging ? 'dragging' : ''} ${showControls ? 'show-controls' : ''}`}
      style={{
        left: `${sticker.x}%`,
        top: `${sticker.y}%`,
        width: `${sticker.width}px`,
        height: `${sticker.height}px`,
        zIndex: sticker.zIndex
      }}
      onMouseDown={handleMouseDown}
      onMouseEnter={() => setShowControls(true)}
      onMouseLeave={() => !isDragging && !isResizing && setShowControls(false)}
    >
      <img src={sticker.imageData} alt="Sticker" draggable={false} />

      {showControls && (
        <>
          <button
            className="sticker-delete"
            onClick={(e) => { e.stopPropagation(); onDelete(sticker.id); }}
          >
            &times;
          </button>
          <div
            className="sticker-resize-handle"
            onMouseDown={handleResizeStart}
          />
        </>
      )}
    </div>
  );
};

export default DraggableSticker;

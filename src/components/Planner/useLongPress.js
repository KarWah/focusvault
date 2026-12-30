import { useRef, useCallback, useMemo } from 'react';

// Long-press via pointer events (mouse, touch, pen). Returns props to spread on an element.
export default function useLongPress(onLongPress, ms = 700) {
  const timer = useRef(null);
  const start = useRef(null);
  const cbRef = useRef(onLongPress);
  cbRef.current = onLongPress;

  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  return useMemo(() => ({
    onPointerDown: (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      start.current = { x: e.clientX, y: e.clientY };
      clear();
      timer.current = setTimeout(() => {
        timer.current = null;
        if (navigator.vibrate) navigator.vibrate(30);
        cbRef.current();
      }, ms);
    },
    onPointerMove: (e) => {
      // Cancel if the finger moves (e.g. scrolling).
      if (start.current && timer.current &&
          Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) clear();
    },
    onPointerUp: clear,
    onPointerLeave: clear,
    onPointerCancel: clear,
    onContextMenu: (e) => e.preventDefault(),
  }), [clear, ms]);
}

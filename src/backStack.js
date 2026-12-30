import { useEffect, useRef, useState } from 'react';

// Makes the phone/browser Back button close things inside the app instead of leaving it.
//
// Every open "layer" (a modal, a non-home tab, the vault, a vault overlay) owns one history
// entry. Back pops the newest entry and we close the newest layer. When a layer closes by
// itself (Cancel, Save, Escape, …) we remove its entry with history.back() and ignore the
// popstate that causes. History entries are interchangeable, so only the count has to match:
// closing a layer that is not the newest one still keeps the counts in step.

const layers = [];
let skipPops = 0; // popstates caused by our own history.back()
let queued = []; // layers opened while one of those back() calls was still in flight

function enter(layer) {
  layers.push(layer);
  window.history.pushState({ fvLayer: layers.length }, '');
}

window.addEventListener('popstate', () => {
  if (skipPops > 0) {
    skipPops -= 1;
    if (skipPops === 0 && queued.length) {
      const q = queued;
      queued = [];
      q.forEach(enter);
    }
    return;
  }
  const top = layers.pop();
  if (top) top.onBack();
});

/** Register a layer; returns release() to call when it closes without Back. */
export function pushLayer(onBack) {
  const layer = { onBack };
  if (skipPops > 0) queued.push(layer);
  else enter(layer);
  return () => {
    const qi = queued.indexOf(layer);
    if (qi >= 0) { queued.splice(qi, 1); return; }
    const i = layers.lastIndexOf(layer);
    if (i < 0) return; // already removed by Back
    layers.splice(i, 1);
    skipPops += 1;
    window.history.back();
  };
}

/**
 * While `active`, Back calls onBack instead of leaving. If the layer is still active after
 * onBack (e.g. one of several stacked overlays closed), it claims a fresh entry.
 */
export function useBackLayer(active, onBack) {
  const cb = useRef(onBack);
  cb.current = onBack;
  const [gen, setGen] = useState(0);
  useEffect(() => {
    if (!active) return undefined;
    return pushLayer(() => {
      cb.current();
      setGen((g) => g + 1);
    });
  }, [active, gen]);
}

/** Back handler for UIs whose overlays already close on Escape. */
export function pressEscape() {
  const target = document.activeElement && document.activeElement !== document.body
    ? document.activeElement
    : document;
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
}

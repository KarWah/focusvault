// Tiny in-app replacements for alert()/confirm()/prompt(): a toast stack and a modal dialog.
// State lives in a module-level store so showing a toast never re-renders the file grid.
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { X, CircleCheck, CircleAlert, Info } from 'lucide-react';
import { useBackLayer } from '../../backStack';
import './Dialogs.css';

const TOAST_ICON = { success: CircleCheck, error: CircleAlert, info: Info };

function createStore(initial) {
  let state = initial;
  const listeners = new Set();
  return {
    get: () => state,
    set: (next) => {
      state = typeof next === 'function' ? next(state) : next;
      listeners.forEach((l) => l());
    },
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

// ---------- Toasts ----------
const toastStore = createStore([]);
let toastSeq = 0;

export function dismissToast(id) {
  toastStore.set((list) => list.filter((t) => t.id !== id));
}

/** toast('Saved') / toast('Failed', { type: 'error', details: ['a.jpg: too big'] }) */
export function toast(message, { type = 'info', details = null, duration } = {}) {
  const id = ++toastSeq;
  const ms = duration ?? (details?.length ? 0 : type === 'error' ? 6000 : 3000);
  toastStore.set((list) => [...list.slice(-3), { id, message, type, details }]);
  if (ms > 0) setTimeout(() => dismissToast(id), ms);
  return id;
}

export function ToastHost() {
  const toasts = useSyncExternalStore(toastStore.subscribe, toastStore.get);
  if (!toasts.length) return null;
  return (
    <div className="vd-toasts" role="status" aria-live="polite">
      {toasts.map((t) => {
        const Icon = TOAST_ICON[t.type] || Info;
        return (
        <div key={t.id} className={`vd-toast vd-toast-${t.type}`}>
          <Icon className="vd-toast-icon" />
          <div className="vd-toast-body">
            <div className="vd-toast-msg">{t.message}</div>
            {t.details?.length > 0 && (
              <ul className="vd-toast-details">
                {t.details.slice(0, 8).map((d, i) => <li key={i}>{d}</li>)}
                {t.details.length > 8 && <li>…and {t.details.length - 8} more</li>}
              </ul>
            )}
          </div>
          <button className="vd-toast-close" onClick={() => dismissToast(t.id)} aria-label="Dismiss"><X /></button>
        </div>
        );
      })}
    </div>
  );
}

// ---------- Confirm / prompt dialog ----------
const dialogStore = createStore(null);
let dialogSeq = 0;

export const isDialogOpen = () => dialogStore.get() !== null;

/** await confirmDialog({ title, message, confirmLabel, danger }) -> boolean */
export function confirmDialog(opts) {
  return new Promise((resolve) => {
    dialogStore.set({ kind: 'confirm', ...opts, resolve, seq: ++dialogSeq });
  });
}

/** await promptDialog({ title, label, value, selectUntil, confirmLabel }) -> string | null */
export function promptDialog(opts) {
  return new Promise((resolve) => {
    dialogStore.set({ kind: 'prompt', ...opts, resolve, seq: ++dialogSeq });
  });
}

export function DialogHost() {
  const dialog = useSyncExternalStore(dialogStore.subscribe, dialogStore.get);
  if (!dialog) return null;
  return <Dialog key={dialog.seq} dialog={dialog} />;
}

function Dialog({ dialog }) {
  const [value, setValue] = useState(dialog.value ?? '');
  const inputRef = useRef(null);
  const okRef = useRef(null);

  const close = (result) => {
    dialogStore.set(null);
    dialog.resolve(result);
  };
  const cancel = () => close(dialog.kind === 'prompt' ? null : false);
  useBackLayer(true, cancel);
  const submit = () => {
    if (dialog.kind === 'prompt') {
      const v = value.trim();
      if (!v) return;
      close(v);
    } else {
      close(true);
    }
  };

  useEffect(() => {
    if (dialog.kind === 'prompt' && inputRef.current) {
      const el = inputRef.current;
      el.focus();
      const end = dialog.selectUntil ?? el.value.length;
      el.setSelectionRange(0, end);
    } else {
      okRef.current?.focus();
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        cancel();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="vd-overlay" onPointerDown={(e) => e.target === e.currentTarget && cancel()}>
      <form
        className="vd-dialog"
        role="dialog"
        aria-modal="true"
        onSubmit={(e) => { e.preventDefault(); submit(); }}
      >
        {dialog.title && <h3 className="vd-title">{dialog.title}</h3>}
        {dialog.message && <p className="vd-message">{dialog.message}</p>}
        {dialog.kind === 'prompt' && (
          <label className="vd-field">
            {dialog.label && <span>{dialog.label}</span>}
            <input
              ref={inputRef}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              maxLength={255}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
        )}
        <div className="vd-actions">
          <button type="button" className="vd-btn" onClick={cancel}>
            {dialog.cancelLabel || 'Cancel'}
          </button>
          <button
            ref={okRef}
            type="submit"
            className={`vd-btn ${dialog.danger ? 'vd-btn-danger' : 'vd-btn-primary'}`}
            disabled={dialog.kind === 'prompt' && !value.trim()}
          >
            {dialog.confirmLabel || 'OK'}
          </button>
        </div>
      </form>
    </div>
  );
}

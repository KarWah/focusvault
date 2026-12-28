import React, { useEffect } from 'react';
import { X, CircleAlert, Sparkles } from 'lucide-react';
import './Toast.css';

/**
 * Single bottom toast. toast = { id, message, actionLabel?, onAction?, error?, duration?,
 *   badge? (e.g. '+15 XP'), level? ({ level, title }: subtle level-up moment) }
 * onDismiss(id) is called after `duration` ms (default 5000) or when closed.
 */
const Toast = ({ toast, onDismiss }) => {
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => onDismiss(toast.id), toast.duration || 5000);
    return () => clearTimeout(t);
  }, [toast, onDismiss]);

  if (!toast) return null;

  return (
    <div className="fv-toast-wrap" role="status" aria-live="polite">
      <div key={toast.id} className={`fv-toast${toast.error ? ' fv-toast-error' : ''}${toast.level ? ' fv-toast-level' : ''}`}>
        {toast.error && <CircleAlert size={16} strokeWidth={1.9} aria-hidden="true" className="fv-toast-icon" />}
        {toast.level && (
          <span className="fv-toast-lvl" aria-hidden="true">
            <Sparkles size={15} strokeWidth={2} />
          </span>
        )}
        <span className="fv-toast-msg">
          {toast.level ? (
            <>
              <span className="fv-toast-lvl-title">Level {toast.level.level} · {toast.level.title}</span>
              <span className="fv-toast-lvl-sub">{toast.message}</span>
            </>
          ) : toast.message}
        </span>
        {toast.badge && <span className="fv-toast-badge">{toast.badge}</span>}
        {toast.actionLabel && (
          <button
            type="button"
            className="fv-toast-action"
            onClick={() => {
              toast.onAction();
              onDismiss(toast.id, true);
            }}
          >
            {toast.actionLabel}
          </button>
        )}
        <button type="button" className="fv-toast-close" aria-label="Dismiss" onClick={() => onDismiss(toast.id)}>
          <X size={15} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

export default Toast;

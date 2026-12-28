import React, { useEffect } from 'react';
import './Toast.css';

/**
 * Single bottom toast. toast = { id, message, actionLabel?, onAction?, error?, duration? }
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
      <div className={`fv-toast${toast.error ? ' fv-toast-error' : ''}`}>
        <span className="fv-toast-msg">{toast.message}</span>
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
        <button
          type="button"
          className="fv-toast-close"
          aria-label="Dismiss"
          onClick={() => onDismiss(toast.id)}
        >
          ×
        </button>
      </div>
    </div>
  );
};

export default Toast;

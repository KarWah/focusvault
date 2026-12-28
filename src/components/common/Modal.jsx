import React, { useEffect, useRef, useId } from 'react';
import { X } from 'lucide-react';
import { useBackLayer } from '../../backStack';
import './Modal.css';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const SHEET_QUERY = '(max-width: 760px)';

/**
 * Accessible dialog. Escape / backdrop click close it (when dismissible), focus moves inside
 * on open and returns to the opener on close, Tab is trapped.
 * On phones it is a bottom sheet that can be dragged down to close.
 */
const Modal = ({
  isOpen,
  onClose,
  title,
  children,
  footer,
  size = 'md',
  dismissible = true,
  className = '',
  hideTitle = false,
}) => {
  const dialogRef = useRef(null);
  const drag = useRef(null);
  const downOnBackdrop = useRef(false);
  const titleId = useId();
  // Phone Back closes the dialog (when it may be dismissed) instead of leaving the app.
  useBackLayer(!!isOpen, () => { if (dismissible) onClose(); });

  useEffect(() => {
    if (!isOpen) return undefined;
    const opener = document.activeElement;
    const el = dialogRef.current;
    const body = el && el.querySelector('.fv-modal-body');
    // On phones don't auto-focus text fields (would pop the keyboard over the sheet)
    // unless the field explicitly asks for it.
    const sheet = window.matchMedia(SHEET_QUERY).matches;
    const auto = el && el.querySelector(sheet ? '[data-autofocus="always"]' : '[data-autofocus]');
    const target = auto || (!sheet && body && body.querySelector(FOCUSABLE)) || el;
    if (target) target.focus({ preventScroll: true });
    return () => {
      if (opener && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      if (dismissible) onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const nodes = dialogRef.current.querySelectorAll(FOCUSABLE);
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  // ---- drag-to-dismiss (touch, sheet mode only) ----
  const onPointerDown = (e) => {
    if (!dismissible || e.pointerType !== 'touch' || !window.matchMedia(SHEET_QUERY).matches) return;
    if (e.target.closest('button')) return;
    drag.current = { y: e.clientY, dy: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    d.dy = Math.max(0, e.clientY - d.y);
    const el = dialogRef.current;
    el.style.transition = 'none';
    el.style.transform = `translateY(${d.dy}px)`;
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const el = dialogRef.current;
    if (d.dy > 110) {
      onClose();
      return;
    }
    el.style.transition = '';
    el.style.transform = '';
  };

  return (
    <div
      className="fv-modal-backdrop"
      // Close only when the press both starts and ends on the backdrop. A long-press that
      // opened the dialog (finger still down) must not close it on release.
      onPointerDown={(e) => {
        downOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (dismissible && downOnBackdrop.current && e.target === e.currentTarget) onClose();
        downOnBackdrop.current = false;
      }}
    >
      <div
        ref={dialogRef}
        className={`fv-modal fv-modal-${size} ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
      >
        <header
          className="fv-modal-header"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <span className="fv-sheet-handle" aria-hidden="true" />
          <h2 id={titleId} className={hideTitle ? 'sr-only' : ''}>{title}</h2>
          {dismissible && (
            <button type="button" className="fv-icon-btn fv-modal-close" onClick={onClose} aria-label="Close">
              <X size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </header>
        <div className="fv-modal-body">{children}</div>
        {footer && <footer className="fv-modal-footer">{footer}</footer>}
      </div>
    </div>
  );
};

export default Modal;

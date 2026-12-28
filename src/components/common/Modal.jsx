import React, { useEffect, useRef, useId } from 'react';
import './Modal.css';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Accessible modal dialog. Escape / backdrop click close it (when dismissible),
 * focus moves inside on open and returns to the opener on close, Tab is trapped.
 * Becomes a full-screen sheet on narrow screens.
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
}) => {
  const dialogRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return undefined;
    const opener = document.activeElement;
    const el = dialogRef.current;
    const body = el && el.querySelector('.fv-modal-body');
    const target = el && (el.querySelector('[data-autofocus]') ||
      (body && body.querySelector(FOCUSABLE)) || el);
    if (target) target.focus();
    return () => {
      if (opener && typeof opener.focus === 'function') opener.focus();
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

  return (
    <div
      className="fv-modal-backdrop"
      onMouseDown={(e) => {
        if (dismissible && e.target === e.currentTarget) onClose();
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
        <header className="fv-modal-header">
          <h2 id={titleId}>{title}</h2>
          {dismissible && (
            <button type="button" className="fv-modal-close" onClick={onClose} aria-label="Close">
              ×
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

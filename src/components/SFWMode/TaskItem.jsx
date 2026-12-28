import React, { memo, useEffect, useRef, useState } from 'react';
import { Check, CalendarDays, Flag, Trash2, RotateCcw, Repeat, Star } from 'lucide-react';
import { cap, dueLabel } from './taskUtils';
import { summarize, shortLabel } from './recurrenceUtils';

const SWIPE_COMMIT = 96; // px
const CHECK_DELAY = 360; // ms: let the check animation play before the row moves away

const I = { size: 14, strokeWidth: 1.9, 'aria-hidden': true };

/**
 * One task row. Tap/click = edit, round check = toggle. On touch screens a horizontal swipe
 * right completes, swipe left deletes (both undoable through the toast).
 */
const TaskItem = ({ todo, overdue, todayStr, contextDate, showCompletedDate, focus, onToggle, onEdit, onDelete }) => {
  const [checking, setChecking] = useState(false);
  const rowRef = useRef(null);
  const wrapRef = useRef(null);
  const swipe = useRef(null);
  const swallowClick = useRef(false);
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);
  // Recurring tasks stay open and move to their next date instead of completing.
  useEffect(() => setChecking(false), [todo.completed, todo.dueDate]);

  const toggle = () => {
    if (todo.completed) {
      onToggle(todo);
      return;
    }
    if (checking) return;
    setChecking(true);
    timer.current = setTimeout(() => onToggle(todo), CHECK_DELAY);
  };

  // ---- touch swipe (direct DOM writes; no re-render while dragging) ----
  const setX = (x, animate) => {
    const el = rowRef.current;
    if (!el) return;
    el.style.transition = animate ? 'transform 180ms ease' : 'none';
    el.style.transform = x ? `translate3d(${x}px,0,0)` : '';
    const wrap = wrapRef.current;
    if (wrap) {
      wrap.dataset.swipe = x > 0 ? 'right' : x < 0 ? 'left' : '';
      wrap.dataset.armed = Math.abs(x) >= SWIPE_COMMIT ? '1' : '';
    }
  };

  const onPointerDown = (e) => {
    if (e.pointerType !== 'touch') return;
    swipe.current = { x: e.clientX, y: e.clientY, dx: 0, lock: null, id: e.pointerId };
  };
  const onPointerMove = (e) => {
    const s = swipe.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!s.lock) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        s.lock = 'x';
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      } else if (Math.abs(dy) > 10) {
        swipe.current = null;
        return;
      } else return;
    }
    s.dx = Math.max(-160, Math.min(160, dx));
    setX(s.dx, false);
  };
  const onPointerEnd = () => {
    const s = swipe.current;
    swipe.current = null;
    if (!s || s.lock !== 'x') return;
    swallowClick.current = true;
    setTimeout(() => { swallowClick.current = false; }, 50);
    if (s.dx <= -SWIPE_COMMIT) {
      setX(-window.innerWidth, true);
      setTimeout(() => onDelete(todo), 170);
    } else if (s.dx >= SWIPE_COMMIT) {
      setX(0, true);
      onToggle(todo);
    } else setX(0, true);
  };
  const onClickCapture = (e) => {
    if (swallowClick.current) {
      e.stopPropagation();
      e.preventDefault();
    }
  };

  const checked = todo.completed || checking;
  const due = todo.dueDate && todo.dueDate !== contextDate
    ? dueLabel(todo.dueDate, todayStr)
    : '';
  const doneLabel = showCompletedDate && todo.completedAt
    ? dueLabel(todo.completedAt.slice(0, 10), todayStr)
    : '';
  const flagged = !todo.completed && (todo.priority === 'urgent' || todo.priority === 'high');

  return (
    <li ref={wrapRef} className="fv-row" data-swipe="">
      <div className="fv-row-bg" aria-hidden="true">
        <span className="fv-row-bg-left">{todo.completed ? <RotateCcw size={18} /> : <Check size={18} />}</span>
        <span className="fv-row-bg-right"><Trash2 size={18} /></span>
      </div>
      <div
        ref={rowRef}
        className={`fv-task prio-${todo.priority}${checked ? ' done' : ''}${checking ? ' checking' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={onClickCapture}
      >
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          className="fv-check"
          onClick={toggle}
          aria-label={`Mark "${todo.title}" ${todo.completed ? 'not done' : 'done'}`}
        >
          <Check size={12} strokeWidth={3} aria-hidden="true" />
        </button>

        <button type="button" className="fv-task-body" onClick={() => onEdit(todo)}>
          <span className="fv-task-title">{todo.title}</span>
          {todo.description && <span className="fv-task-desc">{todo.description}</span>}
          {(due || todo.category || doneLabel || todo.dueTime || todo.recurrence || focus) && (
            <span className="fv-task-meta">
              {doneLabel && (
                <span className="fv-meta fv-num">
                  Done {/^(Today|Yesterday)$/.test(doneLabel) ? doneLabel.toLowerCase() : doneLabel}
                </span>
              )}
              {!doneLabel && (due || todo.dueTime) && (
                <span className={`fv-meta fv-meta-due${overdue ? ' overdue' : ''}`}>
                  <CalendarDays {...I} />
                  <span className="fv-num">
                    {due}
                    {due && todo.dueTime ? ' · ' : ''}
                    {todo.dueTime || ''}
                  </span>
                </span>
              )}
              {todo.recurrence && (
                <span className="fv-meta fv-meta-repeat" title={summarize(todo.recurrence, todo.recurAnchor || todo.dueDate)}>
                  <Repeat {...I} />
                  <span>{shortLabel(todo.recurrence)}</span>
                </span>
              )}
              {focus && (
                <span className="fv-meta fv-meta-focus" title="One of today's top 3">
                  <Star {...I} />
                  <span>Top 3</span>
                </span>
              )}
              {todo.category && (
                <span className={`fv-meta fv-tag cat-${todo.category}`}>
                  <span className="fv-tag-dot" aria-hidden="true" />
                  {cap(todo.category)}
                </span>
              )}
            </span>
          )}
        </button>

        {flagged && (
          <span className={`fv-flag prio-${todo.priority}`} title={`${cap(todo.priority)} priority`}>
            <Flag size={14} strokeWidth={2} aria-hidden="true" />
            <span className="sr-only">{cap(todo.priority)} priority</span>
          </span>
        )}

        <button
          type="button"
          className="fv-icon-btn fv-row-action"
          aria-label={`Delete "${todo.title}"`}
          onClick={() => onDelete(todo)}
        >
          <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </li>
  );
};

export default memo(TaskItem);

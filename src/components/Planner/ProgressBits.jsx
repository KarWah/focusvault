import { memo, useMemo, useState } from 'react';
import { Check, Target, Pencil, MoonStar, ArrowRight, X } from 'lucide-react';
import Modal from '../common/Modal';
import { dueLabel, isOverdue, byDue, addDays } from './taskUtils';
import './Progress.css';

/** Circular progress (0..1). Single series: accent arc on a recessive track. */
export const Ring = ({ value, size = 32, stroke = 3, children, label }) => {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value || 0));
  return (
    <span className="fv-ring" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="fv-ring-track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} />
        <circle
          className="fv-ring-fill"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      {children != null && <span className="fv-ring-label fv-num">{children}</span>}
    </span>
  );
};

/** Level indicator. variant 'card' (desktop sidebar) or 'chip' (phone Today header). */
export const LevelBadge = memo(function LevelBadge({ progress, variant = 'card', onClick, active }) {
  if (!progress) return null;
  const frac = progress.xpForNextLevel ? progress.xpIntoLevel / progress.xpForNextLevel : 0;
  const label = `Level ${progress.level}, ${progress.levelTitle}. ${progress.xpIntoLevel} of ${progress.xpForNextLevel} XP to the next level.`;
  if (variant === 'chip') {
    return (
      <button type="button" className="fv-level-chip" onClick={onClick} aria-label={`${label} Open progress`}>
        <Ring value={frac} size={30} stroke={3}>{progress.level}</Ring>
        <span className="fv-level-chip-text">
          <span className="fv-level-chip-title">{progress.levelTitle}</span>
          <span className="fv-level-chip-xp fv-num">{progress.xpIntoLevel}/{progress.xpForNextLevel} XP</span>
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      className={`fv-level-card${active ? ' active' : ''}`}
      onClick={onClick}
      aria-label={`${label} Open progress`}
      aria-current={active ? 'page' : undefined}
    >
      <Ring value={frac} size={34} stroke={3}>{progress.level}</Ring>
      <span className="fv-level-card-text">
        <span className="fv-level-card-title">{progress.levelTitle}</span>
        <span className="fv-bar" aria-hidden="true"><i style={{ transform: `scaleX(${frac})` }} /></span>
        <span className="fv-level-card-xp fv-num">
          {progress.xpIntoLevel} / {progress.xpForNextLevel} XP
        </span>
      </span>
    </button>
  );
});

/** "Today's focus": up to 3 pinned tasks, or a prompt to pick them. */
export const FocusCard = memo(function FocusCard({ todos, progress, now, onPick, onToggle, onEdit }) {
  const ids = progress?.today?.top3 || [];
  const doneIds = new Set(progress?.today?.top3DoneIds || []);
  const items = ids.map((id) => todos.find((t) => t.id === id)).filter(Boolean);

  if (!items.length) {
    return (
      <section className="fv-focus empty" aria-label="Today's top 3">
        <span className="fv-focus-icon" aria-hidden="true"><Target size={18} strokeWidth={1.75} /></span>
        <div className="fv-focus-text">
          <h3>Pick today&apos;s top 3</h3>
          <p>Three tasks that would make today a good day. +10 XP each, +25 for all three.</p>
        </div>
        <button type="button" className="fv-btn fv-btn-subtle sm" onClick={onPick}>Pick tasks</button>
      </section>
    );
  }

  const done = items.filter((t) => t.completed || doneIds.has(t.id)).length;
  return (
    <section className="fv-focus" aria-label="Today's top 3">
      <header className="fv-focus-head">
        <h3>
          <Target size={15} strokeWidth={2} aria-hidden="true" />
          Today&apos;s focus
        </h3>
        <span className="fv-focus-count fv-num">{done} of {items.length}</span>
        <button type="button" className="fv-icon-btn sm" onClick={onPick} aria-label="Change today's top 3" title="Change">
          <Pencil size={14} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </header>
      <ol className="fv-focus-list">
        {items.map((t, i) => {
          const isDone = t.completed || doneIds.has(t.id);
          const due = t.dueDate && t.dueDate !== now.date ? dueLabel(t.dueDate, now.date) : '';
          const late = !isDone && isOverdue(t, now);
          return (
            <li key={t.id} className={`fv-focus-item${isDone ? ' done' : ''}`}>
              <span className="fv-focus-num fv-num" aria-hidden="true">{i + 1}</span>
              <button
                type="button"
                role="checkbox"
                aria-checked={isDone}
                className="fv-focus-check"
                disabled={isDone && !t.completed}
                onClick={() => onToggle(t)}
                aria-label={`Mark "${t.title}" ${isDone ? 'not done' : 'done'}`}
              >
                <Check size={12} strokeWidth={3} aria-hidden="true" />
              </button>
              <button type="button" className="fv-focus-title" onClick={() => onEdit(t)}>
                <span>{t.title}</span>
                {(due || t.dueTime) && !isDone && (
                  <span className={`fv-focus-meta fv-num${late ? ' overdue' : ''}`}>
                    {due}{due && t.dueTime ? ' · ' : ''}{t.dueTime || ''}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
      {done === items.length && items.length === 3 && (
        <p className="fv-focus-done">All three done. That&apos;s a good day.</p>
      )}
    </section>
  );
});

/** Choose up to 3 open tasks for today. */
export const Top3Picker = ({ todos, now, initial = [], onSave, onClose }) => {
  const [sel, setSel] = useState(() => initial.filter((id) => todos.some((t) => t.id === id && !t.completed)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const groups = useMemo(() => {
    const soon = addDays(now.date, 7);
    const open = todos.filter((t) => !t.completed);
    const g = [
      ['Overdue', open.filter((t) => t.dueDate && t.dueDate < now.date)],
      ['Today', open.filter((t) => t.dueDate === now.date)],
      ['Next 7 days', open.filter((t) => t.dueDate && t.dueDate > now.date && t.dueDate <= soon)],
      ['No date', open.filter((t) => !t.dueDate)],
    ];
    return g.map(([label, list]) => [label, list.sort(byDue)]).filter(([, list]) => list.length);
  }, [todos, now.date]);

  const toggle = (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 3 ? s : [...s, id]));

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await onSave(sel);
      onClose();
    } catch (err) {
      setError(err.message || 'Could not save');
      setSaving(false);
    }
  };

  const footer = (
    <>
      <span className="fv-footer-start fv-pick-count fv-num">{sel.length} / 3 picked</span>
      <button type="button" className="fv-btn fv-btn-subtle" onClick={onClose}>Cancel</button>
      <button type="button" className="fv-btn fv-btn-primary" onClick={save} disabled={saving}>
        {saving ? 'Saving…' : 'Set focus'}
      </button>
    </>
  );

  return (
    <Modal isOpen onClose={onClose} title="Today's top 3" footer={footer}>
      <p className="fv-pick-intro">Pick up to three tasks to focus on. Everything else can wait.</p>
      {groups.length === 0 && <p className="fv-muted-line">No open tasks yet. Add a few first.</p>}
      {groups.map(([label, list]) => (
        <div key={label} className="fv-pick-group">
          <h4 className="fv-pick-heading">{label}</h4>
          <ul className="fv-pick-list">
            {list.slice(0, 25).map((t) => {
              const on = sel.includes(t.id);
              const full = !on && sel.length >= 3;
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    className={`fv-pick-item${on ? ' on' : ''}`}
                    disabled={full}
                    onClick={() => toggle(t.id)}
                  >
                    <span className="fv-pick-box" aria-hidden="true">
                      {on ? <span className="fv-num">{sel.indexOf(t.id) + 1}</span> : null}
                    </span>
                    <span className="fv-pick-title">{t.title}</span>
                    {t.dueDate && (
                      <span className={`fv-pick-due fv-num${t.dueDate < now.date ? ' overdue' : ''}`}>
                        {dueLabel(t.dueDate, now.date)}{t.dueTime ? ` · ${t.dueTime}` : ''}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {error && <p className="fv-form-error" role="alert">{error}</p>}
    </Modal>
  );
};

/** Evening review: move what's left to tomorrow in one tap. */
export const ReviewBanner = ({ doneToday, left, onMove, onClose, busy }) => (
  <section className="fv-review" aria-label="Evening review">
    <span className="fv-focus-icon" aria-hidden="true"><MoonStar size={18} strokeWidth={1.75} /></span>
    <div className="fv-focus-text">
      <h3>{doneToday ? `You finished ${doneToday} today` : 'Evening review'}</h3>
      <p>{left ? `${left} unfinished task${left === 1 ? '' : 's'} left for today.` : 'Nothing left for today. Rest up.'}</p>
    </div>
    {left > 0 && (
      <button type="button" className="fv-btn fv-btn-primary sm" onClick={onMove} disabled={busy}>
        Move to tomorrow <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
      </button>
    )}
    <button type="button" className="fv-icon-btn sm" onClick={onClose} aria-label="Dismiss review">
      <X size={14} strokeWidth={2} aria-hidden="true" />
    </button>
  </section>
);

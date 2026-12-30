import React, { useEffect, useRef, useState } from 'react';
import { Plus, CalendarDays, Flag, Tag, Maximize2, CornerDownLeft } from 'lucide-react';
import ChipSelect from './ChipSelect';
import { PRIORITIES, CATEGORIES, cap, addDays } from './taskUtils';

const DATE_OPTS = [['', 'No date'], ['today', 'Today'], ['tomorrow', 'Tomorrow'], ['week', 'Next week']];
const PRIO_OPTS = PRIORITIES.map((p) => [p, cap(p)]);
const CAT_OPTS = CATEGORIES.map((c) => [c, cap(c)]);

const presetFor = (iso, today) => {
  if (!iso) return '';
  if (iso === today) return 'today';
  if (iso === addDays(today, 1)) return 'tomorrow';
  if (iso === addDays(today, 7)) return 'week';
  return '';
};

/**
 * "Add a task…" bar. Enter creates immediately with the chosen chips;
 * the expand button opens the full form with what was typed.
 */
const QuickAdd = ({ today, defaultDueDate = '', defaultCategory = 'personal', onCreate, onDetails, inputRef }) => {
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState(() => presetFor(defaultDueDate, today));
  const [priority, setPriority] = useState('medium');
  const [category, setCategory] = useState(defaultCategory);
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  const localRef = useRef(null);
  const ref = inputRef || localRef;

  // Reset the chips when the view's defaults change.
  useEffect(() => {
    setWhen(presetFor(defaultDueDate, today));
    setCategory(defaultCategory);
  }, [defaultDueDate, defaultCategory, today]);

  const dueDate = when === 'today' ? today : when === 'tomorrow' ? addDays(today, 1) : when === 'week' ? addDays(today, 7) : null;
  const data = (t) => ({ title: t, priority, category, dueDate, dueTime: null, description: null });

  const submit = async (e) => {
    e.preventDefault();
    const t = title.trim();
    if (!t || busy) return;
    setBusy(true);
    try {
      await onCreate(data(t));
      setTitle('');
      setPriority('medium');
    } catch {
      /* the parent shows a toast; keep the text so nothing is lost */
    } finally {
      setBusy(false);
      ref.current && ref.current.focus();
    }
  };

  const open = focused || !!title;

  return (
    <form
      className={`fv-quickadd${open ? ' open' : ''}`}
      onSubmit={submit}
      onFocus={() => setFocused(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false); }}
    >
      <div className="fv-quickadd-row">
        <Plus size={18} strokeWidth={1.75} aria-hidden="true" className="fv-quickadd-plus" />
        <input
          ref={ref}
          className="fv-quickadd-input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setTitle('');
              e.currentTarget.blur();
            }
          }}
          placeholder="Add a task…"
          aria-label="New task title"
          maxLength={200}
          enterKeyHint="done"
        />
        {title && (
          <span className="fv-kbd" aria-hidden="true">
            <CornerDownLeft size={12} strokeWidth={2} />
          </span>
        )}
      </div>
      {open && (
        <div className="fv-quickadd-opts">
          <ChipSelect icon={CalendarDays} label="Due date" value={when} options={DATE_OPTS} onChange={setWhen} active={!!when} />
          <ChipSelect
            icon={Flag}
            label="Priority"
            value={priority}
            options={PRIO_OPTS}
            onChange={setPriority}
            iconClass={`fv-prio-ico prio-${priority}`}
          />
          <ChipSelect icon={Tag} label="Category" value={category} options={CAT_OPTS} onChange={setCategory} />
          <span className="fv-grow" />
          <button
            type="button"
            className="fv-btn fv-btn-ghost sm"
            onClick={() => {
              onDetails({ ...data(title.trim()) });
              setTitle('');
            }}
          >
            <Maximize2 size={14} strokeWidth={1.9} aria-hidden="true" /> Details
          </button>
          <button type="submit" className="fv-btn fv-btn-primary sm" disabled={!title.trim() || busy}>
            Add
          </button>
        </div>
      )}
    </form>
  );
};

export default QuickAdd;

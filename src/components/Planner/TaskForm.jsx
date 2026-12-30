import React, { useState } from 'react';
import { CalendarDays, Clock, Flag, Tag, Trash2, X, Repeat } from 'lucide-react';
import Modal from '../common/Modal';
import { PRIORITIES, CATEGORIES, cap, addDays, dueLabel } from './taskUtils';
import RepeatPicker from './RepeatPicker';
import { firstOnOrAfter } from './recurrenceUtils';
import './TaskForm.css';

const ic = { size: 16, strokeWidth: 1.75, 'aria-hidden': true };

/** Create/edit a task. onSave(data, id?) returns a promise; errors are shown inline. */
const TaskForm = ({ todo, initial = {}, today, onSave, onDelete, onClose }) => {
  const editing = !!todo;
  const [form, setForm] = useState(() => ({
    title: todo ? todo.title : initial.title || '',
    description: (todo ? todo.description : initial.description) || '',
    priority: todo ? todo.priority : initial.priority || 'medium',
    category: (todo ? todo.category : initial.category) || 'personal',
    dueDate: (todo ? todo.dueDate : initial.dueDate) || '',
    dueTime: (todo ? todo.dueTime : initial.dueTime) || '',
    recurrence: (todo ? todo.recurrence : initial.recurrence) || null,
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const patch = (p) => setForm((f) => ({ ...f, ...p }));
  const set = (key) => (e) => patch({ [key]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    const title = form.title.trim();
    if (!title) {
      setError('Give the task a title.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(
        {
          title,
          description: form.description.trim() || null,
          priority: form.priority,
          category: form.category,
          dueDate: form.dueDate || null,
          dueTime: (form.dueDate && form.dueTime) || null,
          recurrence: form.recurrence || null,
        },
        editing ? todo.id : undefined
      );
      onClose();
    } catch (err) {
      setError(err.message || 'Could not save the task.');
      setSaving(false);
    }
  };

  const presets = [
    ['Today', today],
    ['Tomorrow', addDays(today, 1)],
    ['Next week', addDays(today, 7)],
  ];

  const footer = (
    <>
      {editing && onDelete && (
        <button
          type="button"
          className="fv-btn fv-btn-ghost danger fv-footer-start"
          onClick={() => {
            onDelete(todo);
            onClose();
          }}
        >
          <Trash2 size={15} strokeWidth={1.75} aria-hidden="true" /> Delete
        </button>
      )}
      <button type="button" className="fv-btn fv-btn-subtle" onClick={onClose}>
        Cancel
      </button>
      <button type="submit" form="fv-task-form" className="fv-btn fv-btn-primary" disabled={saving}>
        {saving ? 'Saving…' : editing ? 'Save' : 'Add task'}
      </button>
    </>
  );

  return (
    <Modal isOpen onClose={onClose} title={editing ? 'Edit task' : 'New task'} footer={footer}>
      <form id="fv-task-form" className="fv-form" onSubmit={handleSubmit} noValidate>
        <input
          data-autofocus={editing ? 'true' : 'always'}
          className="fv-title-input"
          value={form.title}
          onChange={set('title')}
          placeholder="Task name"
          aria-label="Title"
          maxLength={200}
          required
          enterKeyHint="done"
        />
        <textarea
          className="fv-desc-input"
          value={form.description}
          onChange={set('description')}
          placeholder="Notes"
          aria-label="Description"
          rows={2}
        />

        <div className="fv-props">
          <div className="fv-prop">
            <span className="fv-prop-label"><CalendarDays {...ic} /> Due</span>
            <div className="fv-prop-control">
              <div className="fv-seg-wrap">
                {presets.map(([label, iso]) => (
                  <button
                    key={label}
                    type="button"
                    className={`fv-pill${form.dueDate === iso ? ' on' : ''}`}
                    aria-pressed={form.dueDate === iso}
                    onClick={() => patch({ dueDate: form.dueDate === iso ? '' : iso, ...(form.dueDate === iso ? { dueTime: '' } : {}) })}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="fv-clearable">
                <input
                  type="date"
                  className="fv-input fv-num"
                  value={form.dueDate}
                  onChange={set('dueDate')}
                  aria-label="Due date"
                />
                {form.dueDate && (
                  <button type="button" className="fv-icon-btn sm" aria-label="Clear due date" onClick={() => patch({ dueDate: '', dueTime: '' })}>
                    <X size={14} strokeWidth={2} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="fv-prop">
            <span className="fv-prop-label"><Clock {...ic} /> Time</span>
            <div className="fv-prop-control">
              <div className="fv-clearable">
                <input
                  type="time"
                  className="fv-input fv-num"
                  value={form.dueTime}
                  onChange={set('dueTime')}
                  disabled={!form.dueDate}
                  aria-label="Due time"
                  title={form.dueDate ? undefined : 'Pick a date first'}
                />
                {form.dueTime && (
                  <button type="button" className="fv-icon-btn sm" aria-label="Clear time" onClick={() => patch({ dueTime: '' })}>
                    <X size={14} strokeWidth={2} aria-hidden="true" />
                  </button>
                )}
              </div>
              {!form.dueDate && <span className="fv-prop-hint">Set a date first</span>}
            </div>
          </div>

          <div className="fv-prop fv-prop-top">
            <span className="fv-prop-label"><Repeat {...ic} /> Repeat</span>
            <div className="fv-prop-control">
              <RepeatPicker
                value={form.recurrence}
                onChange={(recurrence) => patch({ recurrence })}
                anchor={form.dueDate || (form.recurrence ? firstOnOrAfter(form.recurrence, today, today) : today)}
                today={today}
              />
              {form.recurrence && !form.dueDate && (
                <span className="fv-prop-hint">
                  Starts {dueLabel(firstOnOrAfter(form.recurrence, today, today) || today, today).toLowerCase()}
                </span>
              )}
            </div>
          </div>

          <div className="fv-prop">
            <span className="fv-prop-label"><Flag {...ic} /> Priority</span>
            <div className="fv-prop-control">
              <div className="fv-seg" role="radiogroup" aria-label="Priority">
                {PRIORITIES.map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="radio"
                    aria-checked={form.priority === p}
                    className={`fv-seg-btn${form.priority === p ? ' on' : ''}`}
                    onClick={() => patch({ priority: p })}
                  >
                    <span className={`fv-prio-dot prio-${p}`} aria-hidden="true" />
                    {cap(p)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="fv-prop">
            <span className="fv-prop-label"><Tag {...ic} /> Category</span>
            <div className="fv-prop-control">
              <div className="fv-seg-wrap" role="radiogroup" aria-label="Category">
                {CATEGORIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={form.category === c}
                    className={`fv-pill cat-${c}${form.category === c ? ' on' : ''}`}
                    onClick={() => patch({ category: c })}
                  >
                    <span className="fv-tag-dot" aria-hidden="true" />
                    {cap(c)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {error && <p className="fv-form-error" role="alert">{error}</p>}
      </form>
    </Modal>
  );
};

export default TaskForm;

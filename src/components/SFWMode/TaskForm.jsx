import React, { useState } from 'react';
import Modal from '../common/Modal';
import { PRIORITIES, CATEGORIES, cap } from './taskUtils';
import './TaskForm.css';

/** Create/edit a task. onSave(data, id?) returns a promise; errors are shown inline. */
const TaskForm = ({ todo, defaultDueDate = '', onSave, onClose }) => {
  const editing = !!todo;
  const [form, setForm] = useState(() => ({
    title: todo ? todo.title : '',
    description: (todo && todo.description) || '',
    priority: todo ? todo.priority : 'medium',
    category: (todo && todo.category) || 'personal',
    dueDate: todo ? todo.dueDate || '' : defaultDueDate,
    dueTime: (todo && todo.dueTime) || '',
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    const title = form.title.trim();
    if (!title) {
      setError('Please enter a title.');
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
        },
        editing ? todo.id : undefined
      );
      onClose();
    } catch (err) {
      setError(err.message || 'Could not save the task.');
      setSaving(false);
    }
  };

  const footer = (
    <>
      <button type="button" className="fv-btn fv-btn-secondary" onClick={onClose}>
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
        <label className="fv-field">
          <span className="fv-label">Title</span>
          <input
            data-autofocus
            className="fv-input"
            value={form.title}
            onChange={set('title')}
            placeholder="What needs to be done?"
            maxLength={200}
            required
          />
        </label>

        <label className="fv-field">
          <span className="fv-label">Description (optional)</span>
          <textarea
            className="fv-textarea"
            value={form.description}
            onChange={set('description')}
            rows={3}
          />
        </label>

        <div className="fv-form-row">
          <label className="fv-field">
            <span className="fv-label">Priority</span>
            <select className="fv-select" value={form.priority} onChange={set('priority')}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>{cap(p)}</option>
              ))}
            </select>
          </label>
          <label className="fv-field">
            <span className="fv-label">Category</span>
            <select className="fv-select" value={form.category} onChange={set('category')}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{cap(c)}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="fv-form-row">
          <div className="fv-field">
            <label className="fv-label" htmlFor="fv-task-date">Due date</label>
            <div className="fv-clearable">
              <input
                id="fv-task-date"
                type="date"
                className="fv-input"
                value={form.dueDate}
                onChange={set('dueDate')}
              />
              {form.dueDate && (
                <button
                  type="button"
                  className="fv-icon-btn"
                  aria-label="Clear due date"
                  onClick={() => setForm((f) => ({ ...f, dueDate: '', dueTime: '' }))}
                >
                  ×
                </button>
              )}
            </div>
          </div>
          <div className="fv-field">
            <label className="fv-label" htmlFor="fv-task-time">Time (optional)</label>
            <div className="fv-clearable">
              <input
                id="fv-task-time"
                type="time"
                className="fv-input"
                value={form.dueTime}
                onChange={set('dueTime')}
                disabled={!form.dueDate}
                title={form.dueDate ? undefined : 'Pick a date first'}
              />
              {form.dueTime && (
                <button
                  type="button"
                  className="fv-icon-btn"
                  aria-label="Clear time"
                  onClick={() => setForm((f) => ({ ...f, dueTime: '' }))}
                >
                  ×
                </button>
              )}
            </div>
          </div>
        </div>

        {error && <p className="fv-form-error" role="alert">{error}</p>}
      </form>
    </Modal>
  );
};

export default TaskForm;

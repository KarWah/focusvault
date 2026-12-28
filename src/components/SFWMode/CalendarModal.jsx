import React, { useState } from 'react';
import Modal from '../common/Modal';
import { EVENT_TYPES } from './taskUtils';
import './TaskForm.css';

/** Create/edit a calendar note. onSave(data, id?) returns a promise. */
const CalendarModal = ({ event, date, onSave, onClose }) => {
  const editing = !!event;
  const [form, setForm] = useState(() => ({
    title: event ? event.title : '',
    type: event ? event.type : 'note',
    date: event ? event.date : date,
    notify: event ? !!event.notify : false,
    notifyTime: (event && event.notifyTime) || '',
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    const title = form.title.trim();
    if (!title) return setError('Please enter a title.');
    if (!form.date) return setError('Please pick a date.');
    setSaving(true);
    setError('');
    try {
      await onSave(
        {
          title,
          type: form.type,
          date: form.date,
          notify: form.notify,
          notifyTime: form.notifyTime || null,
        },
        editing ? event.id : undefined
      );
      onClose();
    } catch (err) {
      setError(err.message || 'Could not save the note.');
      setSaving(false);
    }
    return undefined;
  };

  const footer = (
    <>
      <button type="button" className="fv-btn fv-btn-secondary" onClick={onClose}>
        Cancel
      </button>
      <button type="submit" form="fv-note-form" className="fv-btn fv-btn-primary" disabled={saving}>
        {saving ? 'Saving…' : editing ? 'Save' : 'Add note'}
      </button>
    </>
  );

  return (
    <Modal isOpen onClose={onClose} title={editing ? 'Edit note' : 'New note'} footer={footer}>
      <form id="fv-note-form" className="fv-form" onSubmit={handleSubmit} noValidate>
        <label className="fv-field">
          <span className="fv-label">Title</span>
          <input
            data-autofocus
            className="fv-input"
            value={form.title}
            onChange={set('title')}
            placeholder="e.g. Dentist, Mom's birthday…"
            maxLength={200}
          />
        </label>

        <div className="fv-form-row">
          <label className="fv-field">
            <span className="fv-label">Type</span>
            <select className="fv-select" value={form.type} onChange={set('type')}>
              {EVENT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.icon} {t.label}
                </option>
              ))}
            </select>
          </label>
          <label className="fv-field">
            <span className="fv-label">Date</span>
            <input type="date" className="fv-input" value={form.date} onChange={set('date')} required />
          </label>
        </div>

        <label className="fv-inline-check">
          <input
            type="checkbox"
            className="fv-check"
            checked={form.notify}
            onChange={(e) => setForm((f) => ({ ...f, notify: e.target.checked }))}
          />
          Send me a reminder
        </label>

        <div className="fv-field">
          <label className="fv-label" htmlFor="fv-note-time">
            Time {form.notify ? '(reminder at 09:00 if empty)' : '(optional)'}
          </label>
          <div className="fv-clearable">
            <input
              id="fv-note-time"
              type="time"
              className="fv-input"
              value={form.notifyTime}
              onChange={set('notifyTime')}
            />
            {form.notifyTime && (
              <button
                type="button"
                className="fv-icon-btn"
                aria-label="Clear time"
                onClick={() => setForm((f) => ({ ...f, notifyTime: '' }))}
              >
                ×
              </button>
            )}
          </div>
        </div>

        {error && <p className="fv-form-error" role="alert">{error}</p>}
      </form>
    </Modal>
  );
};

export default CalendarModal;

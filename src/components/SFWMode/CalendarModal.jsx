import React, { useState } from 'react';
import { CalendarDays, Clock, Bell, Shapes, Trash2, X, Repeat } from 'lucide-react';
import RepeatPicker from './RepeatPicker';
import Modal from '../common/Modal';
import Switch from './Switch';
import { EVENT_TYPES } from './taskUtils';
import './TaskForm.css';

const ic = { size: 16, strokeWidth: 1.75, 'aria-hidden': true };

/** Create/edit a calendar note. onSave(data, id?) returns a promise. */
const CalendarModal = ({ event, date, onSave, onDelete, onClose }) => {
  const editing = !!event;
  const [form, setForm] = useState(() => ({
    title: event ? event.title : '',
    type: event ? event.type : 'note',
    date: event ? event.date : date,
    notify: event ? !!event.notify : false,
    notifyTime: (event && event.notifyTime) || '',
    recurrence: (event && event.recurrence) || null,
  }));
  // Birthdays repeat yearly unless the user chose otherwise.
  const [repeatTouched, setRepeatTouched] = useState(editing);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const patch = (p) => setForm((f) => ({ ...f, ...p }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    const title = form.title.trim();
    if (!title) return setError('Give the note a title.');
    if (!form.date) return setError('Pick a date.');
    setSaving(true);
    setError('');
    try {
      await onSave(
        {
          title, type: form.type, date: form.date, notify: form.notify, notifyTime: form.notifyTime || null,
          recurrence: form.recurrence || null,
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
      {editing && onDelete && (
        <button
          type="button"
          className="fv-btn fv-btn-ghost danger fv-footer-start"
          onClick={() => {
            onDelete(event);
            onClose();
          }}
        >
          <Trash2 size={15} strokeWidth={1.75} aria-hidden="true" /> Delete
        </button>
      )}
      <button type="button" className="fv-btn fv-btn-subtle" onClick={onClose}>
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
        <input
          data-autofocus={editing ? 'true' : 'always'}
          className="fv-title-input"
          value={form.title}
          onChange={(e) => patch({ title: e.target.value })}
          placeholder="Dentist, Mom's birthday…"
          aria-label="Title"
          maxLength={200}
          enterKeyHint="done"
        />

        <div className="fv-props">
          <div className="fv-prop">
            <span className="fv-prop-label"><Shapes {...ic} /> Type</span>
            <div className="fv-prop-control">
              <div className="fv-seg" role="radiogroup" aria-label="Type">
                {EVENT_TYPES.map(({ value, label, Icon }) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={form.type === value}
                    className={`fv-seg-btn type-${value}${form.type === value ? ' on' : ''}`}
                    onClick={() => patch({
                      type: value,
                      ...(!repeatTouched ? { recurrence: value === 'birthday' ? { freq: 'yearly', interval: 1 } : null } : {}),
                    })}
                  >
                    <Icon size={14} strokeWidth={1.9} aria-hidden="true" />
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="fv-prop">
            <span className="fv-prop-label"><CalendarDays {...ic} /> Date</span>
            <div className="fv-prop-control">
              <input
                type="date"
                className="fv-input fv-num"
                value={form.date}
                onChange={(e) => patch({ date: e.target.value })}
                aria-label="Date"
                required
              />
            </div>
          </div>

          <div className="fv-prop fv-prop-top">
            <span className="fv-prop-label"><Repeat {...ic} /> Repeat</span>
            <div className="fv-prop-control">
              <RepeatPicker
                value={form.recurrence}
                onChange={(recurrence) => { setRepeatTouched(true); patch({ recurrence }); }}
                anchor={form.date}
                modes={['never', 'weekly', 'monthly', 'yearly', 'custom']}
              />
            </div>
          </div>

          <div className="fv-prop">
            <span className="fv-prop-label"><Clock {...ic} /> Time</span>
            <div className="fv-prop-control">
              <div className="fv-clearable">
                <input
                  type="time"
                  className="fv-input fv-num"
                  value={form.notifyTime}
                  onChange={(e) => patch({ notifyTime: e.target.value })}
                  aria-label="Time"
                />
                {form.notifyTime && (
                  <button type="button" className="fv-icon-btn sm" aria-label="Clear time" onClick={() => patch({ notifyTime: '' })}>
                    <X size={14} strokeWidth={2} aria-hidden="true" />
                  </button>
                )}
              </div>
              {form.notify && !form.notifyTime && <span className="fv-prop-hint">Reminder at 09:00</span>}
            </div>
          </div>

          <div className="fv-prop">
            <span className="fv-prop-label"><Bell {...ic} /> Remind me</span>
            <div className="fv-prop-control">
              <Switch checked={form.notify} onChange={(v) => patch({ notify: v })} label="Send a reminder" />
            </div>
          </div>
        </div>

        {error && <p className="fv-form-error" role="alert">{error}</p>}
      </form>
    </Modal>
  );
};

export default CalendarModal;

import React, { useState } from 'react';
import './TodoList.css'; 

const CalendarModal = ({ date, events, onClose, onSave, onDelete }) => {
  const [note, setNote] = useState('');
  const [type, setType] = useState('note');
  const [notify, setNotify] = useState(false);
  const [notifyTime, setNotifyTime] = useState('09:00');

  // Helper to get local date string (avoids timezone issues)
  const getLocalDateString = (d) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  // Store as YYYY-MM-DD internally
  const [selectedDate, setSelectedDate] = useState(getLocalDateString(date));

  // Display value in YY/MM/DD format
  const [dateInput, setDateInput] = useState(() => {
    const yy = String(date.getFullYear()).slice(-2);
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    return `${yy}/${mm}/${dd}`;
  });

  const dateStr = getLocalDateString(date);
  const dayEvents = events.filter(e => e.date === dateStr);

  // Format date as YY/MM/DD for display (from YYYY-MM-DD string)
  const formatDateDisplay = (dateString) => {
    if (!dateString) return '';
    // Parse directly from string to avoid timezone issues
    const [year, month, day] = dateString.split('-');
    const yy = year.slice(-2);
    return `${yy}/${month}/${day}`;
  };

  // Parse YY/MM/DD input to YYYY-MM-DD
  const handleDateInput = (value) => {
    setDateInput(value);

    // Try to parse YY/MM/DD format
    const match = value.match(/^(\d{2})\/(\d{2})\/(\d{2})$/);
    if (match) {
      const [, yy, mm, dd] = match;
      const year = 2000 + parseInt(yy);
      const isoDate = `${year}-${mm}-${dd}`;
      setSelectedDate(isoDate);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave({
      date: selectedDate,
      title: note,
      type,
      notify,
      notifyTime: notify ? notifyTime : null,
    });
    setNote('');
    setNotify(false);
    setNotifyTime('09:00');
    setSelectedDate(dateStr);
    setDateInput(formatDateDisplay(dateStr));
  };

  return (
    /* CHANGED: specific class name to avoid collision with generic Modal */
    <div className="calendar-modal-overlay" onClick={onClose}>
      <div className="calendar-modal-content" onClick={e => e.stopPropagation()}>
        
        <div className="modal-header">
          <h3>{formatDateDisplay(dateStr)} - {date.toLocaleDateString(undefined, { weekday: 'long' })}</h3>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>

        <div className="modal-body">
          {/* Existing Events List */}
          <div className="events-list">
            {dayEvents.length === 0 && <p className="text-muted">No notes for this day.</p>}
            {dayEvents.map(event => (
              <div key={event.id} className={`event-item type-${event.type}`}>
                <div className="event-info">
                  <span className="event-badge">{event.type}</span>
                  <span>{event.title}</span>
                </div>
                <button onClick={() => onDelete(event.id)} className="delete-note-btn">×</button>
              </div>
            ))}
          </div>

          {/* Add New Event Form */}
          <form onSubmit={handleSubmit} className="add-event-form">
            <h4>Add Note</h4>
            <input
              type="text"
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="Enter note or event..."
              required
              className="sleek-input"
            />

            <div className="form-row">
              <input
                type="text"
                value={dateInput}
                onChange={e => handleDateInput(e.target.value)}
                placeholder="YY/MM/DD"
                className="sleek-input date-input"
                maxLength={8}
              />
              <select value={type} onChange={e => setType(e.target.value)} className="sleek-select">
                <option value="note">📝 Note</option>
                <option value="birthday">🎂 Birthday</option>
                <option value="deadline">⚠️ Deadline</option>
              </select>
            </div>

            <div className="form-row">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={notify}
                  onChange={e => setNotify(e.target.checked)}
                />
                Notify me
              </label>

              {notify && (
                <input
                  type="time"
                  value={notifyTime}
                  onChange={e => setNotifyTime(e.target.value)}
                  className="sleek-input time-input"
                />
              )}
            </div>

            <button type="submit" className="sleek-btn primary">Add Entry</button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default CalendarModal;
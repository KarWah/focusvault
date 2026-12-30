import { memo } from 'react';
import { Plus, Bell, Trash2, CalendarCheck, Repeat, ExternalLink } from 'lucide-react';
import { googleTime } from './googleUtils';
import TaskItem from './TaskItem';
import { eventType, isOverdue, longDateFmt, parseISODate } from './taskUtils';

export const NoteRow = memo(function NoteRow({ ev, onEdit, onDelete }) {
  const { Icon, label } = eventType(ev.type);
  return (
    <li className={`fv-note type-${ev.type}`}>
      <button type="button" className="fv-note-body" onClick={() => onEdit(ev)}>
        <span className="fv-note-icon" title={label}>
          <Icon size={15} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <span className="fv-note-title">{ev.title}</span>
        {ev.recurrence && <Repeat size={12} strokeWidth={2} className="fv-note-repeat" aria-label="Repeats" />}
        {(ev.notify || ev.notifyTime) && (
          <span className="fv-note-time fv-num">
            {ev.notify && <Bell size={12} strokeWidth={2} aria-label="Reminder on" />}
            {ev.notifyTime || ''}
          </span>
        )}
      </button>
      <button
        type="button"
        className="fv-icon-btn fv-row-action"
        aria-label={`Delete ${label.toLowerCase()} ${ev.title}`}
        onClick={() => onDelete(ev)}
      >
        <Trash2 size={15} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </li>
  );
});

/** Read-only event from a connected Google calendar; opens it in Google Calendar. */
export const GoogleRow = memo(function GoogleRow({ ev }) {
  const time = googleTime(ev);
  return (
    <li className="fv-note fv-gevent">
      <a className="fv-note-body" href={ev.htmlLink || undefined} target="_blank" rel="noopener noreferrer" title={ev.calendarName || 'Google Calendar'}>
        <span className="fv-note-icon" aria-hidden="true">
          <span className="fv-gevent-dot" style={ev.color ? { background: ev.color } : undefined} />
        </span>
        <span className="fv-note-title">{ev.title || '(no title)'}</span>
        <span className="fv-note-time fv-num">{time || 'All day'}</span>
        {ev.htmlLink && <ExternalLink size={12} strokeWidth={2} className="fv-gevent-link" aria-label="Open in Google Calendar" />}
      </a>
    </li>
  );
});

/** Notes + tasks for one selected day (desktop side panel, phone calendar tab). */
const DayAgenda = ({
  date, now, events, tasks, googleEvents = [], hiddenCount = 0,
  onToday, onAddNote, onEditNote, onDeleteNote, onAddTask,
  onToggle, onEdit, onDelete,
}) => {
  const isToday = date === now.date;
  const empty = events.length === 0 && tasks.length === 0 && googleEvents.length === 0 && !hiddenCount;
  return (
    <section className="fv-agenda" aria-labelledby="fv-agenda-title">
      <header className="fv-agenda-head">
        <div className="fv-agenda-titles">
          <h3 id="fv-agenda-title">{isToday ? 'Today' : longDateFmt.format(parseISODate(date))}</h3>
          {isToday && <p>{longDateFmt.format(parseISODate(date))}</p>}
        </div>
        {!isToday && (
          <button type="button" className="fv-btn fv-btn-ghost sm" onClick={onToday}>Today</button>
        )}
      </header>

      {empty ? (
        <div className="fv-empty sm">
          <CalendarCheck size={18} strokeWidth={1.75} aria-hidden="true" />
          <p>Nothing planned.</p>
        </div>
      ) : (
        <>
          {(events.length > 0 || googleEvents.length > 0) && (
            <ul className="fv-notes">
              {googleEvents.map((ev) => <GoogleRow key={`g-${ev.id}`} ev={ev} />)}
              {events.map((ev) => (
                <NoteRow key={ev.id} ev={ev} onEdit={onEditNote} onDelete={onDeleteNote} />
              ))}
            </ul>
          )}
          {hiddenCount > 0 && (
            <p className="fv-agenda-note fv-num">
              {hiddenCount} task{hiddenCount === 1 ? '' : 's'} due, listed in Today
            </p>
          )}
          {tasks.length > 0 && (
            <ul className="fv-list compact">
              {tasks.map((t) => (
                <TaskItem
                  key={t.id}
                  todo={t}
                  overdue={isOverdue(t, now)}
                  todayStr={now.date}
                  contextDate={date}
                  onToggle={onToggle}
                  onEdit={onEdit}
                  onDelete={onDelete}
                />
              ))}
            </ul>
          )}
        </>
      )}

      <div className="fv-agenda-actions">
        <button type="button" className="fv-btn fv-btn-subtle sm" onClick={() => onAddTask(date)}>
          <Plus size={15} strokeWidth={2} aria-hidden="true" /> Task
        </button>
        <button type="button" className="fv-btn fv-btn-subtle sm" onClick={() => onAddNote(date)}>
          <Plus size={15} strokeWidth={2} aria-hidden="true" /> Note
        </button>
      </div>
    </section>
  );
};

export default memo(DayAgenda);

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Calendar from 'react-calendar';
import { api } from '../../api';
import TaskManager from './TaskManager';
import TaskStats from './TaskStats';
import TaskForm from './TaskForm';
import CalendarModal from './CalendarModal';
import NotificationSettings from './NotificationSettings';
import Toast from '../common/Toast';
import useLongPress from './useLongPress';
import { toISODate, toHHMM, parseISODate, EVENT_TYPES, PRIORITY_RANK } from './taskUtils';
import 'react-calendar/dist/Calendar.css';
import './TodoList.css';

const POLL_MS = 60000;

const currentNow = () => {
  const d = new Date();
  return { date: toISODate(d), time: toHHMM(d) };
};

// Keep object identity for unchanged items so memoized rows don't re-render.
function reconcile(prev, next) {
  if (!Array.isArray(next)) return prev;
  const byId = new Map(prev.map((x) => [x.id, x]));
  let same = prev.length === next.length;
  const out = next.map((n, i) => {
    const p = byId.get(n.id);
    if (p && Object.keys(n).every((k) => p[k] === n[k])) {
      if (prev[i] !== p) same = false;
      return p;
    }
    same = false;
    return n;
  });
  return same ? prev : out;
}

const replaceById = (list, item) => list.map((x) => (x.id === item.id ? item : x));

const longDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const shortDate = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const eventIcon = (type) => (EVENT_TYPES.find((t) => t.value === type) || EVENT_TYPES[0]).icon;

let toastSeq = 0;

const TodoList = ({ onVaultRequest }) => {
  const [todos, setTodos] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [now, setNow] = useState(currentNow);
  const [selectedDate, setSelectedDate] = useState(() => toISODate(new Date()));
  const [calendarOpen, setCalendarOpen] = useState(false); // phones only
  const [taskForm, setTaskForm] = useState(null); // null | { todo?, dueDate? }
  const [noteForm, setNoteForm] = useState(null); // null | { event?, date }
  const [showSettings, setShowSettings] = useState(false);
  const [toast, setToast] = useState(null);

  // Deferred delete (for undo): { kind:'todo'|'event', item, toastId }
  const pendingDelete = useRef(null);
  const brandPress = useLongPress(() => onVaultRequest && onVaultRequest(), 700);

  // ---------- toast + deferred delete ----------
  const flushPending = useCallback(() => {
    const p = pendingDelete.current;
    if (!p) return;
    pendingDelete.current = null;
    const remove = p.kind === 'todo' ? api.todos.remove : api.events.remove;
    const setList = p.kind === 'todo' ? setTodos : setEvents;
    remove(p.item.id).catch((err) => {
      if (err.status === 404) return;
      setList((prev) => (prev.some((x) => x.id === p.item.id) ? prev : [...prev, p.item]));
      setToast({ id: ++toastSeq, message: `Couldn't delete: ${err.message}`, error: true });
    });
  }, []);

  const showToast = useCallback(
    (t) => {
      const id = ++toastSeq;
      flushPending();
      setToast({ ...t, id });
      return id;
    },
    [flushPending]
  );

  const showError = useCallback(
    (prefix, err) => showToast({ message: `${prefix}: ${err.message || err}`, error: true }),
    [showToast]
  );

  const dismissToast = useCallback(
    (id, viaAction) => {
      const p = pendingDelete.current;
      if (p && p.toastId === id && !viaAction) flushPending();
      setToast((t) => (t && t.id === id ? null : t));
    },
    [flushPending]
  );

  const scheduleDelete = useCallback(
    (kind, item, label) => {
      flushPending();
      const setList = kind === 'todo' ? setTodos : setEvents;
      setList((prev) => prev.filter((x) => x.id !== item.id));
      const toastId = ++toastSeq;
      pendingDelete.current = { kind, item, toastId };
      setToast({
        id: toastId,
        message: `${label} deleted`,
        actionLabel: 'Undo',
        onAction: () => {
          if (pendingDelete.current && pendingDelete.current.toastId === toastId) {
            pendingDelete.current = null;
            setList((prev) => [...prev, item]);
          }
        },
      });
    },
    [flushPending]
  );

  // Commit a pending delete when leaving (e.g. switching to the vault).
  useEffect(() => flushPending, [flushPending]);

  // ---------- data loading ----------
  const load = useCallback(async (quiet) => {
    try {
      const [t, e] = await Promise.all([api.todos.list(), api.events.list()]);
      const p = pendingDelete.current;
      const skip = (kind) => (x) => !(p && p.kind === kind && p.item.id === x.id);
      setTodos((prev) => reconcile(prev, (t || []).filter(skip('todo'))));
      setEvents((prev) => reconcile(prev, (e || []).filter(skip('event'))));
      setLoadError('');
    } catch (err) {
      if (!quiet) setLoadError(err.message || 'Failed to load');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(false);
    let timer = null;
    const tick = () => {
      setNow((n) => {
        const c = currentNow();
        return c.date === n.date && c.time === n.time ? n : c;
      });
      load(true);
    };
    const start = () => {
      if (!timer) timer = setInterval(tick, POLL_MS);
    };
    const stop = () => {
      clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else {
        tick();
        start();
      }
    };
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [load]);

  // ---------- todo actions ----------
  const saveTask = useCallback(async (data, id) => {
    // Throws to the form on failure.
    if (id) {
      const updated = await api.todos.update(id, data);
      setTodos((prev) => replaceById(prev, updated));
    } else {
      const created = await api.todos.create(data);
      setTodos((prev) => [...prev, created]);
    }
  }, []);

  const toggleTask = useCallback(
    async (todo) => {
      const completed = !todo.completed;
      setTodos((prev) => prev.map((x) => (x.id === todo.id ? { ...x, completed } : x)));
      try {
        const updated = await api.todos.update(todo.id, { completed });
        setTodos((prev) => replaceById(prev, updated));
      } catch (err) {
        setTodos((prev) => prev.map((x) => (x.id === todo.id ? { ...x, completed: todo.completed } : x)));
        showError("Couldn't update task", err);
      }
    },
    [showError]
  );

  const deleteTask = useCallback((todo) => scheduleDelete('todo', todo, 'Task'), [scheduleDelete]);
  const editTask = useCallback((todo) => setTaskForm({ todo }), []);
  const addTask = useCallback((dueDate) => setTaskForm({ dueDate: dueDate || '' }), []);

  // ---------- note actions ----------
  const saveNote = useCallback(async (data, id) => {
    if (id) {
      const updated = await api.events.update(id, data);
      setEvents((prev) => replaceById(prev, updated));
    } else {
      const created = await api.events.create(data);
      setEvents((prev) => [...prev, created]);
    }
  }, []);

  // ---------- derived ----------
  const { taskDates, eventDates } = useMemo(() => {
    const td = new Set();
    for (const t of todos) if (t.dueDate && !t.completed) td.add(t.dueDate);
    const ed = new Set(events.map((e) => e.date));
    return { taskDates: td, eventDates: ed };
  }, [todos, events]);

  const dayTasks = useMemo(
    () =>
      todos
        .filter((t) => t.dueDate === selectedDate)
        .sort(
          (a, b) =>
            a.completed - b.completed ||
            (a.dueTime || '99').localeCompare(b.dueTime || '99') ||
            PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
        ),
    [todos, selectedDate]
  );

  const dayEvents = useMemo(
    () =>
      events
        .filter((e) => e.date === selectedDate)
        .sort((a, b) => (a.notifyTime || '').localeCompare(b.notifyTime || '')),
    [events, selectedDate]
  );

  const selectedDateObj = useMemo(() => parseISODate(selectedDate), [selectedDate]);

  const tileContent = useCallback(
    ({ date, view }) => {
      if (view !== 'month') return null;
      const ds = toISODate(date);
      const hasTask = taskDates.has(ds);
      const hasEvent = eventDates.has(ds);
      if (!hasTask && !hasEvent) return null;
      return (
        <span className="fv-cal-dots" aria-hidden="true">
          {hasTask && <span className="fv-dot fv-dot-task" />}
          {hasEvent && <span className="fv-dot fv-dot-event" />}
        </span>
      );
    },
    [taskDates, eventDates]
  );

  const onCalendarChange = useCallback((d) => {
    setSelectedDate(toISODate(d));
    setCalendarOpen(false);
  }, []);

  const isToday = selectedDate === now.date;
  const dayTitle = isToday ? 'Today' : longDate.format(selectedDateObj);

  return (
    <div className="fv-dashboard">
      {/* ---------- Sidebar (stacks on top on phones) ---------- */}
      <aside className="fv-sidebar">
        <div className="fv-brand-row">
          <div className="fv-brand" {...brandPress}>
            <h1>FocusVault</h1>
            <p>Productivity &amp; Secure Storage</p>
          </div>
          <button
            type="button"
            className="fv-icon-btn fv-mobile-only"
            aria-label="Notification settings"
            onClick={() => setShowSettings(true)}
          >
            🔔
          </button>
        </div>

        <section className={`fv-cal-section${calendarOpen ? ' open' : ''}`}>
          <button
            type="button"
            className="fv-cal-toggle fv-mobile-only"
            aria-expanded={calendarOpen}
            aria-controls="fv-cal-body"
            onClick={() => setCalendarOpen((v) => !v)}
          >
            <span>📅 {isToday ? 'Today' : shortDate.format(selectedDateObj)}</span>
            <span className="fv-cal-toggle-hint">{calendarOpen ? 'Hide calendar ▴' : 'Calendar ▾'}</span>
          </button>
          <div id="fv-cal-body" className="fv-cal-body">
            <Calendar
              onChange={onCalendarChange}
              value={selectedDateObj}
              tileContent={tileContent}
              className="fv-calendar"
              prev2Label={null}
              next2Label={null}
            />
          </div>
        </section>

        <TaskStats todos={todos} now={now} />

        <button
          type="button"
          className="fv-btn fv-btn-secondary fv-settings-btn fv-desktop-only"
          onClick={() => setShowSettings(true)}
        >
          🔔 Notifications
        </button>
      </aside>

      {/* ---------- Main ---------- */}
      <main className="fv-main">
        {loadError && (
          <div className="fv-banner" role="alert">
            <span>Couldn&apos;t load your tasks: {loadError}</span>
            <button type="button" className="fv-btn fv-btn-secondary" onClick={() => load(false)}>
              Retry
            </button>
          </div>
        )}

        <section className="fv-day" aria-labelledby="fv-day-title">
          <div className="fv-day-header">
            <div>
              <h2 id="fv-day-title">{dayTitle}</h2>
              {isToday && <p className="fv-day-sub">{longDate.format(selectedDateObj)}</p>}
            </div>
            <div className="fv-day-actions">
              {!isToday && (
                <button type="button" className="fv-btn fv-btn-ghost" onClick={() => setSelectedDate(now.date)}>
                  Back to today
                </button>
              )}
              <button
                type="button"
                className="fv-btn fv-btn-secondary"
                onClick={() => setNoteForm({ date: selectedDate })}
              >
                + Note
              </button>
            </div>
          </div>

          <div className="fv-day-grid">
            <div className="fv-day-col">
              <h3 className="fv-day-col-title">Notes &amp; events</h3>
              {dayEvents.length === 0 ? (
                <p className="fv-empty-small">No notes for this day.</p>
              ) : (
                <ul className="fv-day-list">
                  {dayEvents.map((ev) => (
                    <li key={ev.id} className={`fv-note fv-note-${ev.type}`}>
                      <span className="fv-note-icon" aria-hidden="true">{eventIcon(ev.type)}</span>
                      <span className="fv-note-text">
                        <span className="fv-note-title">{ev.title}</span>
                        {(ev.notify || ev.notifyTime) && (
                          <span className="fv-note-time">
                            {ev.notify ? '🔔 ' : ''}
                            {ev.notifyTime || 'All day'}
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        className="fv-icon-btn"
                        aria-label={`Edit note ${ev.title}`}
                        onClick={() => setNoteForm({ event: ev, date: ev.date })}
                      >
                        ✎
                      </button>
                      <button
                        type="button"
                        className="fv-icon-btn danger"
                        aria-label={`Delete note ${ev.title}`}
                        onClick={() => scheduleDelete('event', ev, 'Note')}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="fv-day-col">
              <h3 className="fv-day-col-title">
                {isToday ? 'Due today' : `Due ${shortDate.format(selectedDateObj)}`}
              </h3>
              {dayTasks.length === 0 ? (
                <p className="fv-empty-small">Nothing due.</p>
              ) : (
                <ul className="fv-day-list">
                  {dayTasks.map((t) => (
                    <li key={t.id} className={`fv-day-task${t.completed ? ' done' : ''}`}>
                      <label className="fv-check-hit">
                        <input
                          type="checkbox"
                          className="fv-check"
                          checked={t.completed}
                          onChange={() => toggleTask(t)}
                          aria-label={`Mark "${t.title}" ${t.completed ? 'not done' : 'done'}`}
                        />
                      </label>
                      <button type="button" className="fv-day-task-title" onClick={() => editTask(t)}>
                        <span className={`fv-prio-dot prio-${t.priority}`} aria-hidden="true" />
                        {t.title}
                      </button>
                      {t.dueTime && <span className="fv-day-task-time">{t.dueTime}</span>}
                    </li>
                  ))}
                </ul>
              )}
              <button type="button" className="fv-link-btn" onClick={() => addTask(selectedDate)}>
                + Add task for {isToday ? 'today' : 'this day'}
              </button>
            </div>
          </div>
        </section>

        <TaskManager
          todos={todos}
          now={now}
          loading={loading}
          onAdd={addTask}
          onToggle={toggleTask}
          onEdit={editTask}
          onDelete={deleteTask}
        />
      </main>

      {taskForm && (
        <TaskForm
          todo={taskForm.todo}
          defaultDueDate={taskForm.dueDate}
          onSave={saveTask}
          onClose={() => setTaskForm(null)}
        />
      )}

      {noteForm && (
        <CalendarModal
          event={noteForm.event}
          date={noteForm.date}
          onSave={saveNote}
          onClose={() => setNoteForm(null)}
        />
      )}

      {showSettings && <NotificationSettings onClose={() => setShowSettings(false)} />}

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
};

export default TodoList;

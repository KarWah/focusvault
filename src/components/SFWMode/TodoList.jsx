import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Sun, CalendarDays, Inbox, CircleCheck, CalendarRange, Settings, Plus, ListChecks, RotateCw, Trophy,
} from 'lucide-react';
import { api } from '../../api';
import TaskViews, { viewTitle } from './TaskViews';
import TaskStats from './TaskStats';
import TaskForm from './TaskForm';
import CalendarModal from './CalendarModal';
import NotificationSettings from './NotificationSettings';
import MiniCalendar from './MiniCalendar';
import DayAgenda from './DayAgenda';
import ProgressView from './ProgressView';
import { LevelBadge, Top3Picker } from './ProgressBits';
import useGoogleEvents from './useGoogleEvents';
import { googleOn, googleDates } from './googleUtils';
import { expandEvents, eventsOn } from './recurrenceUtils';
import Toast from '../common/Toast';
import useLongPress from './useLongPress';
import useMedia from './useMedia';
import { toISODate, toHHMM, addDays, CATEGORIES, cap, byDue, dueLabel, parseISODate } from './taskUtils';
import { useBackLayer } from '../../backStack';
import './TodoList.css';

const POLL_MS = 60000;

const currentNow = () => {
  const d = new Date();
  return { date: toISODate(d), time: toHHMM(d) };
};

const sameValue = (a, b) => a === b || (a && b && typeof a === 'object' && JSON.stringify(a) === JSON.stringify(b));

// Keep object identity for unchanged items so memoized rows don't re-render.
function reconcile(prev, next) {
  if (!Array.isArray(next)) return prev;
  const byId = new Map(prev.map((x) => [x.id, x]));
  let same = prev.length === next.length;
  const out = next.map((n, i) => {
    const p = byId.get(n.id);
    if (p && Object.keys(n).every((k) => sameValue(p[k], n[k]))) {
      if (prev[i] !== p) same = false;
      return p;
    }
    same = false;
    return n;
  });
  return same ? prev : out;
}

const replaceById = (list, item) => list.map((x) => (x.id === item.id ? item : x));
// Completion responses are "Todo + extras"; keep only the Todo fields in state.
const EXTRAS = ['xpGained', 'xpBreakdown', 'levelUp', 'rolledOver', 'completedOccurrence', 'undone', 'xpRemoved'];
const stripExtras = (t) => {
  const out = { ...t };
  for (const k of EXTRAS) delete out[k];
  return out;
};
// An event instance (recurring occurrence) -> the stored series.
const seriesOf = (ev) => (ev.seriesDate ? (({ seriesDate, ...rest }) => ({ ...rest, date: seriesDate }))(ev) : ev);
const VIEWS = ['today', 'upcoming', 'all', 'completed', 'calendar', 'settings', 'progress'];
const browserTz = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return null; }
};
function nextLabel(date, today) {
  const rel = dueLabel(date, today);
  return /^(Today|Tomorrow)$/.test(rel) ? rel.toLowerCase() : `on ${rel}`;
}
const byTime = (a, b) => (a.notifyTime || '').localeCompare(b.notifyTime || '');

const NAV = [
  { id: 'today', label: 'Today', Icon: Sun },
  { id: 'upcoming', label: 'Upcoming', Icon: CalendarDays },
  { id: 'all', label: 'All tasks', Icon: Inbox },
  { id: 'completed', label: 'Completed', Icon: CircleCheck },
];
const PROGRESS_NAV = { id: 'progress', label: 'Progress', Icon: Trophy };
const TABS = [
  { id: 'today', label: 'Today', Icon: Sun },
  { id: 'upcoming', label: 'Upcoming', Icon: CalendarDays },
  { id: 'calendar', label: 'Calendar', Icon: CalendarRange },
  { id: 'all', label: 'Tasks', Icon: Inbox },
  { id: 'settings', label: 'Settings', Icon: Settings },
];
const navIcon = { size: 18, strokeWidth: 1.75, 'aria-hidden': true };

let toastSeq = 0;

const TodoList = ({ onVaultRequest }) => {
  const isPhone = useMedia('(max-width: 760px)');
  const isWide = useMedia('(min-width: 1180px)');

  const [todos, setTodos] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [now, setNow] = useState(currentNow);
  const [view, setView] = useState('today');
  const [selectedDate, setSelectedDate] = useState(() => toISODate(new Date()));
  const [taskForm, setTaskForm] = useState(null); // null | { todo? , initial? }
  const [noteForm, setNoteForm] = useState(null); // null | { event?, date }
  const [toast, setToast] = useState(null);
  const [scrolled, setScrolled] = useState(false);
  const [progress, setProgress] = useState(null);
  const [top3Open, setTop3Open] = useState(false);
  const [review, setReview] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const openTaskId = useRef(null);
  const tzSynced = useRef(false);

  const quickRef = useRef(null);
  const mainRef = useRef(null);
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
      const [t, e, prog] = await Promise.all([
        api.todos.list(), api.events.list(), api.progress.get().catch(() => null),
      ]);
      if (prog) setProgress(prog);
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

  const refreshProgress = useCallback(() => {
    api.progress.get().then(setProgress).catch(() => {});
  }, []);

  // Deep links from notifications: /?view=today&top3=1 | &review=1 | &task=<id>
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (![...params.keys()].length) return;
    const v = params.get('view');
    if (v && VIEWS.includes(v)) setView(v);
    if (params.get('top3') === '1') setTop3Open(true);
    if (params.get('review') === '1') setReview(true);
    const task = Number(params.get('task'));
    if (Number.isInteger(task) && task > 0) openTaskId.current = task;
    window.history.replaceState(null, '', window.location.pathname + window.location.hash);
  }, []);
  useEffect(() => {
    if (!openTaskId.current || !todos.length) return;
    const t = todos.find((x) => x.id === openTaskId.current);
    openTaskId.current = null;
    if (t) setTaskForm({ todo: t });
  }, [todos]);

  // Keep the server's timezone (used for nudges, "today" and XP) in step with this device.
  useEffect(() => {
    if (!progress || tzSynced.current) return;
    tzSynced.current = true;
    const tz = browserTz();
    if (tz && progress.settings.timezone !== tz) api.progress.saveSettings({ timezone: tz }).then(setProgress).catch(() => {});
  }, [progress]);

  const progressOn = !!(progress && progress.settings.enabled);
  const celebrate = progressOn && progress.settings.celebrate;

  // ---------- todo actions ----------
  const saveTask = useCallback(async (data, id) => {
    // Throws to the form on failure.
    if (id) {
      const updated = stripExtras(await api.todos.update(id, data));
      setTodos((prev) => replaceById(prev, updated));
    } else {
      const created = stripExtras(await api.todos.create(data));
      setTodos((prev) => [...prev, created]);
    }
    refreshProgress();
  }, [refreshProgress]);

  const quickCreate = useCallback(
    async (data) => {
      try {
        const created = stripExtras(await api.todos.create(data));
        setTodos((prev) => [...prev, created]);
      } catch (err) {
        showError("Couldn't add task", err);
        throw err;
      }
    },
    [showError]
  );

  const undoComplete = useCallback(
    async (todo) => {
      try {
        const r = stripExtras(await api.todos.undoComplete(todo.id));
        setTodos((prev) => replaceById(prev, r));
        refreshProgress();
      } catch (err) {
        showError("Couldn't undo", err);
      }
    },
    [refreshProgress, showError]
  );

  const toggleTask = useCallback(
    async (todo) => {
      const completed = !todo.completed;
      // Recurring tasks don't complete; they move to the next date when the server answers.
      if (!todo.recurrence || !completed) {
        setTodos((prev) => prev.map((x) => (x.id === todo.id ? { ...x, completed } : x)));
      }
      try {
        const r = await api.todos.update(todo.id, { completed });
        const updated = stripExtras(r);
        setTodos((prev) => replaceById(prev, updated));
        if (completed) {
          const xp = progressOn && r.xpGained > 0 ? `+${r.xpGained} XP` : null;
          showToast({
            message: r.rolledOver ? `Done. Next one ${nextLabel(updated.dueDate, now.date)}` : 'Task completed',
            badge: xp,
            level: celebrate && r.levelUp ? r.levelUp : null,
            actionLabel: 'Undo',
            onAction: () => undoComplete(updated),
            duration: r.levelUp && celebrate ? 7000 : 5000,
          });
        }
        refreshProgress();
      } catch (err) {
        setTodos((prev) => prev.map((x) => (x.id === todo.id ? { ...x, completed: todo.completed } : x)));
        showError("Couldn't update task", err);
      }
    },
    [showError, showToast, undoComplete, refreshProgress, progressOn, celebrate, now.date]
  );

  const saveTop3 = useCallback(async (ids) => {
    const today = await api.progress.setTop3(ids);
    setProgress((p) => (p ? { ...p, today } : p));
  }, []);

  const moveUnfinished = useCallback(async () => {
    setReviewBusy(true);
    try {
      const r = await api.todos.rescheduleOverdue('tomorrow');
      await load(true);
      setReview(false);
      showToast({ message: r.count ? `Moved ${r.count} task${r.count === 1 ? '' : 's'} to tomorrow` : 'Nothing to move' });
    } catch (err) {
      showError("Couldn't move tasks", err);
    } finally {
      setReviewBusy(false);
    }
  }, [load, showToast, showError]);

  const deleteTask = useCallback((todo) => scheduleDelete('todo', todo, 'Task'), [scheduleDelete]);
  const editTask = useCallback((todo) => setTaskForm({ todo }), []);
  const addTask = useCallback((dueDate) => setTaskForm({ initial: { dueDate: dueDate || '' } }), []);
  const openDetails = useCallback((initial) => setTaskForm({ initial }), []);

  // ---------- note actions ----------
  const addNote = useCallback((date) => setNoteForm({ date }), []);
  const editNote = useCallback((ev) => {
    const series = seriesOf(ev);
    setNoteForm({ event: series, date: series.date });
  }, []);
  const deleteNote = useCallback((ev) => scheduleDelete('event', seriesOf(ev), 'Note'), [scheduleDelete]);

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
  const { taskDates, counts } = useMemo(() => {
    const td = new Set();
    const c = { today: 0, upcoming: 0, all: 0, completed: 0 };
    for (const k of CATEGORIES) c[`cat:${k}`] = 0;
    for (const t of todos) {
      if (t.completed) {
        c.completed += 1;
        continue;
      }
      c.all += 1;
      c[`cat:${t.category}`] = (c[`cat:${t.category}`] || 0) + 1;
      if (t.dueDate) {
        td.add(t.dueDate);
        if (t.dueDate <= now.date) c.today += 1;
        else c.upcoming += 1;
      }
    }
    return { taskDates: td, counts: c };
  }, [todos, now.date]);

  // Google events around the selected month (and today).
  const gRange = useMemo(() => {
    const d = parseISODate(selectedDate);
    const from = toISODate(new Date(d.getFullYear(), d.getMonth(), 1 - 7));
    const to = toISODate(new Date(d.getFullYear(), d.getMonth() + 1, 7));
    return { from: from < now.date ? from : now.date, to: to > now.date ? to : now.date };
  }, [selectedDate, now.date]);
  const googleEvents = useGoogleEvents(gRange.from, gRange.to);

  // Calendar dots: notes (recurring ones expanded ~13 months around today) + Google events.
  const eventDates = useMemo(() => {
    const set = new Set();
    for (const e of expandEvents(events, addDays(now.date, -400), addDays(now.date, 400))) set.add(e.date);
    for (const g of googleEvents) for (const d of googleDates(g)) set.add(d);
    return set;
  }, [events, googleEvents, now.date]);

  const dayTasks = useMemo(
    () => todos.filter((t) => t.dueDate === selectedDate).sort((a, b) => a.completed - b.completed || byDue(a, b)),
    [todos, selectedDate]
  );
  const dayEvents = useMemo(
    () => eventsOn(events, selectedDate)
      .map((e) => (e.date === selectedDate ? e : { ...e, date: selectedDate, seriesDate: e.date }))
      .sort(byTime),
    [events, selectedDate]
  );
  const dayGoogle = useMemo(() => googleOn(googleEvents, selectedDate), [googleEvents, selectedDate]);
  const todayGoogle = useMemo(() => googleOn(googleEvents, now.date), [googleEvents, now.date]);

  // The calendar view only exists when there is no side panel.
  const effView = (isWide && view === 'calendar') || (view === 'progress' && progress && !progressOn) ? 'today' : view;

  const go = useCallback((v) => {
    setView(v);
    setScrolled(false);
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, []);
  const goToday = useCallback(() => setSelectedDate(now.date), [now.date]);
  // Back from any other tab returns to Today; Back on Today leaves the app.
  useBackLayer(view !== 'today', () => go('today'));

  // Default due date for "+" (phone FAB / keyboard) depends on the view.
  const newTask = useCallback(() => {
    if (!isPhone && quickRef.current && !['completed', 'calendar', 'settings', 'progress'].includes(effView)) {
      quickRef.current.focus();
      return;
    }
    const dueDate = effView === 'today' ? now.date
      : effView === 'upcoming' ? addDays(now.date, 1)
        : effView === 'calendar' ? selectedDate : '';
    const category = effView.startsWith('cat:') ? effView.slice(4) : undefined;
    setTaskForm({ initial: { dueDate, category } });
  }, [isPhone, effView, now.date, selectedDate]);

  // "n" = new task (desktop), when not typing and no dialog is open.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'n' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (taskForm || noteForm || top3Open || document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      newTask();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [newTask, taskForm, noteForm, top3Open]);

  const onMainScroll = useCallback((e) => {
    const s = e.currentTarget.scrollTop > 40;
    setScrolled((p) => (p === s ? p : s));
  }, []);

  // On wide screens the Today list already shows today's tasks; don't repeat them in the panel.
  const panelHidesTasks = isWide && effView === 'today' && selectedDate === now.date;
  const taskHandlers = { onToggle: toggleTask, onEdit: editTask, onDelete: deleteTask };
  const agenda = (
    <DayAgenda
      date={selectedDate}
      now={now}
      events={dayEvents}
      tasks={panelHidesTasks ? [] : dayTasks}
      googleEvents={dayGoogle}
      hiddenCount={panelHidesTasks ? dayTasks.filter((t) => !t.completed).length : 0}
      onToday={goToday}
      onAddNote={addNote}
      onEditNote={editNote}
      onDeleteNote={deleteNote}
      onAddTask={addTask}
      {...taskHandlers}
    />
  );
  const calendar = (
    <MiniCalendar
      value={selectedDate}
      today={now.date}
      onChange={setSelectedDate}
      taskDates={taskDates}
      eventDates={eventDates}
    />
  );

  let content;
  const saveProgressSettings = useCallback(async (s) => {
    const p = await api.progress.saveSettings(s);
    setProgress(p);
    return p;
  }, []);
  const openProgress = useCallback(() => go('progress'), [go]);

  if (effView === 'settings') {
    content = (
      <NotificationSettings
        progressSettings={progress ? progress.settings : null}
        onSaveProgress={saveProgressSettings}
        onOpenProgress={progressOn ? openProgress : null}
      />
    );
  } else if (effView === 'progress') content = <ProgressView progress={progress} onSaveSettings={saveProgressSettings} />;
  else if (effView === 'calendar') {
    content = (
      <div className="fv-view fv-calendar-view">
        <header className="fv-view-head">
          <div className="fv-view-titles">
            <h1 className="fv-view-title">Calendar</h1>
          </div>
        </header>
        <div className="fv-card">{calendar}</div>
        {agenda}
      </div>
    );
  } else {
    content = (
      <TaskViews
        view={effView}
        todos={todos}
        events={events}
        now={now}
        loading={loading}
        isPhone={isPhone}
        isWide={isWide}
        quickRef={quickRef}
        onCreate={quickCreate}
        onDetails={openDetails}
        onAddTask={addTask}
        onAddNote={addNote}
        onEditNote={editNote}
        onDeleteNote={deleteNote}
        progress={progress}
        googleToday={todayGoogle}
        headerExtra={isPhone && effView === 'today' && progressOn ? (
          <LevelBadge progress={progress} variant="chip" onClick={openProgress} />
        ) : null}
        onPickTop3={() => setTop3Open(true)}
        review={review && effView === 'today'}
        onReviewMove={moveUnfinished}
        onReviewClose={() => setReview(false)}
        reviewBusy={reviewBusy}
        {...taskHandlers}
      />
    );
  }

  const navItem = ({ id, label, Icon }) => (
    <button
      key={id}
      type="button"
      className={`fv-nav-item${effView === id ? ' active' : ''}`}
      aria-current={effView === id ? 'page' : undefined}
      onClick={() => go(id)}
    >
      <Icon {...navIcon} />
      <span className="fv-nav-label">{label}</span>
      {counts[id] > 0 && id !== 'completed' && <span className="fv-nav-count fv-num">{counts[id]}</span>}
    </button>
  );

  const brand = (
    <div className="fv-brand" {...brandPress}>
      <span className="fv-brand-mark" aria-hidden="true">
        <ListChecks size={15} strokeWidth={2} />
      </span>
      <span className="fv-brand-name">FocusVault</span>
    </div>
  );

  return (
    <div className={`fv-app${isPhone ? ' phone' : ''}${isWide ? ' wide' : ''}`}>
      {!isPhone && (
        <aside className="fv-sidebar">
          {brand}
          <nav className="fv-nav" aria-label="Views">
            {NAV.map(navItem)}
            {!isWide && navItem({ id: 'calendar', label: 'Calendar', Icon: CalendarRange })}
            {progressOn && navItem(PROGRESS_NAV)}
          </nav>
          <div className="fv-nav-group">
            <h2 className="fv-nav-heading">Categories</h2>
            <nav className="fv-nav" aria-label="Categories">
              {CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`fv-nav-item cat-${c}${effView === `cat:${c}` ? ' active' : ''}`}
                  aria-current={effView === `cat:${c}` ? 'page' : undefined}
                  onClick={() => go(`cat:${c}`)}
                >
                  <span className="fv-nav-dot" aria-hidden="true"><span className="fv-tag-dot" /></span>
                  <span className="fv-nav-label">{cap(c)}</span>
                  {counts[`cat:${c}`] > 0 && <span className="fv-nav-count fv-num">{counts[`cat:${c}`]}</span>}
                </button>
              ))}
            </nav>
          </div>
          <div className="fv-sidebar-foot">
            {progressOn && <LevelBadge progress={progress} onClick={openProgress} active={effView === 'progress'} />}
            {navItem({ id: 'settings', label: 'Settings', Icon: Settings })}
          </div>
        </aside>
      )}

      {isPhone && (
        <header className={`fv-appbar${scrolled ? ' scrolled' : ''}`}>
          <div className="fv-appbar-lead">
            {brand}
            <span className="fv-appbar-title" aria-hidden={!scrolled}>
              {effView === 'calendar' ? 'Calendar' : effView === 'settings' ? 'Settings' : effView === 'progress' ? 'Progress' : viewTitle(effView)}
            </span>
          </div>
          {effView === 'calendar' && selectedDate !== now.date && (
            <button type="button" className="fv-btn fv-btn-subtle sm" onClick={goToday}>Today</button>
          )}
        </header>
      )}

      <main className="fv-main" ref={mainRef} onScroll={isPhone ? onMainScroll : undefined}>
        {loadError && (
          <div className="fv-banner" role="alert">
            <span>Couldn&apos;t load your tasks: {loadError}</span>
            <button type="button" className="fv-btn fv-btn-subtle sm" onClick={() => load(false)}>
              <RotateCw size={14} strokeWidth={1.9} aria-hidden="true" /> Retry
            </button>
          </div>
        )}
        {content}
      </main>

      {isWide && (
        <aside className="fv-panel" aria-label="Calendar">
          <div className="fv-panel-cal">{calendar}</div>
          {agenda}
          <TaskStats todos={todos} now={now} />
        </aside>
      )}

      {isPhone && effView !== 'settings' && effView !== 'progress' && (
        <button type="button" className="fv-fab" onClick={newTask} aria-label="New task">
          <Plus size={24} strokeWidth={2} aria-hidden="true" />
        </button>
      )}

      {isPhone && (
        <nav className="fv-tabbar" aria-label="Views">
          {TABS.map(({ id, label, Icon }) => {
            const active = effView === id || (id === 'all' && (effView === 'completed' || effView.startsWith('cat:')))
              || (id === 'today' && effView === 'progress');
            return (
              <button
                key={id}
                type="button"
                className={`fv-tab${active ? ' active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => go(id)}
              >
                <Icon size={22} strokeWidth={active ? 2 : 1.6} aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {taskForm && (
        <TaskForm
          todo={taskForm.todo}
          initial={taskForm.initial}
          today={now.date}
          onSave={saveTask}
          onDelete={deleteTask}
          onClose={() => setTaskForm(null)}
        />
      )}

      {noteForm && (
        <CalendarModal
          event={noteForm.event}
          date={noteForm.date}
          onSave={saveNote}
          onDelete={deleteNote}
          onClose={() => setNoteForm(null)}
        />
      )}

      {/* Wait for progress so the picker starts with today's current picks (it reads them once). */}
      {top3Open && progress && (
        <Top3Picker
          todos={todos}
          now={now}
          initial={progress.today.top3}
          onSave={saveTop3}
          onClose={() => setTop3Open(false)}
        />
      )}

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
};

export default TodoList;

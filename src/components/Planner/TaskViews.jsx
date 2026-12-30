import React, { memo, useMemo, useState } from 'react';
import {
  Search, X, Flag, Tag, ArrowUpDown, ChevronRight, Sun, CalendarDays, Inbox, CircleCheck, SearchX, Plus,
} from 'lucide-react';
import TaskItem from './TaskItem';
import QuickAdd from './QuickAdd';
import ChipSelect from './ChipSelect';
import TaskStats from './TaskStats';
import { NoteRow, GoogleRow } from './DayAgenda';
import { FocusCard, ReviewBanner } from './ProgressBits';
import { eventsOn, nextAfter } from './recurrenceUtils';
import {
  PRIORITIES, CATEGORIES, cap, isOverdue, addDays, dueLabel, dayHeadFmt, longDateFmt, parseISODate, toISODate,
  SORTS, byDue, byCompletedDesc,
} from './taskUtils';

export const VIEW_TITLES = { today: 'Today', upcoming: 'Upcoming', all: 'All tasks', completed: 'Completed' };
export const viewTitle = (view) => VIEW_TITLES[view] || (view.startsWith('cat:') ? cap(view.slice(4)) : '');

const PRIO_FILTER = [['all', 'Any priority'], ...PRIORITIES.map((p) => [p, cap(p)])];
const CAT_FILTER = [['all', 'Any category'], ...CATEGORIES.map((c) => [c, cap(c)])];
const SORT_OPTS = [['due', 'Due date'], ['priority', 'Priority'], ['created', 'Newest']];
const monthDayFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const localDay = (iso) => (iso ? toISODate(new Date(iso)) : '');

const Empty = ({ icon: Icon, text, children }) => (
  <div className="fv-empty">
    <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
    <p>{text}</p>
    {children}
  </div>
);

const Section = ({ title, count, tone, action, children }) => (
  <section className="fv-section">
    {title != null && (
      <h3 className={`fv-section-title${tone ? ` ${tone}` : ''}`}>
        <span className="fv-section-label">{title}</span>
        {count != null && <span className="fv-section-count fv-num">{count}</span>}
        {action && <span className="fv-section-action">{action}</span>}
      </h3>
    )}
    {children}
  </section>
);

const Collapsible = ({ label, count, children }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="fv-collapsible">
      <button type="button" className="fv-collapse-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <ChevronRight size={15} strokeWidth={2} aria-hidden="true" className={`fv-caret${open ? ' open' : ''}`} />
        {label}
        <span className="fv-section-count fv-num">{count}</span>
      </button>
      {open && children}
    </div>
  );
};

const TaskViews = ({
  view, todos, events, now, loading, isPhone, isWide, quickRef,
  onToggle, onEdit, onDelete, onCreate, onDetails, onAddTask, onAddNote, onEditNote, onDeleteNote,
  progress, googleToday = [], headerExtra, onPickTop3, review, onReviewMove, onReviewClose, reviewBusy,
}) => {
  const focusIds = progress && progress.settings.enabled ? progress.today.top3 : null;
  const [query, setQuery] = useState('');
  const [priority, setPriority] = useState('all');
  const [category, setCategory] = useState('all');
  const [sort, setSort] = useState('due');
  const catView = view.startsWith('cat:') ? view.slice(4) : null;
  const effCategory = catView || category;

  const list = (items, opts = {}) => (
    <ul className="fv-list">
      {items.map((t) => (
        <TaskItem
          key={t.id}
          todo={t}
          overdue={isOverdue(t, now)}
          todayStr={now.date}
          contextDate={opts.contextDate}
          showCompletedDate={opts.completedDate}
          focus={!opts.noFocus && !!focusIds && focusIds.includes(t.id)}
          onToggle={onToggle}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      ))}
    </ul>
  );

  // ---------- data per view ----------
  const data = useMemo(() => {
    if (view === 'today') {
      const overdue = [];
      const today = [];
      const doneToday = [];
      const pinned = new Set(focusIds || []);
      for (const t of todos) {
        if (t.completed) {
          if (localDay(t.completedAt) === now.date) doneToday.push(t);
        } else if (pinned.has(t.id)) continue; // shown in the focus card
        else if (t.dueDate && t.dueDate < now.date) overdue.push(t);
        else if (t.dueDate === now.date) today.push(t);
      }
      overdue.sort(byDue);
      today.sort(byDue);
      doneToday.sort(byCompletedDesc);
      const notes = eventsOn(events, now.date)
        .map((e) => (e.date === now.date ? e : { ...e, date: now.date, seriesDate: e.date }))
        .sort((a, b) => (a.notifyTime || '').localeCompare(b.notifyTime || ''));
      return { overdue, today, doneToday, notes };
    }
    if (view === 'upcoming') {
      const groups = new Map();
      const get = (d) => {
        if (!groups.has(d)) groups.set(d, { date: d, tasks: [], notes: [] });
        return groups.get(d);
      };
      for (const t of todos) if (!t.completed && t.dueDate && t.dueDate > now.date) get(t.dueDate).tasks.push(t);
      for (const e of events) {
        if (!e.recurrence) {
          if (e.date > now.date) get(e.date).notes.push(e);
          continue;
        }
        // Recurring notes: only the next occurrence, so a weekly note doesn't flood the list.
        const next = nextAfter(e.recurrence, e.date, now.date);
        if (next) get(next).notes.push(next === e.date ? e : { ...e, date: next, seriesDate: e.date });
      }
      const out = [...groups.values()].sort((a, b) => a.date.localeCompare(b.date));
      for (const g of out) {
        g.tasks.sort(byDue);
        g.notes.sort((a, b) => (a.notifyTime || '').localeCompare(b.notifyTime || ''));
      }
      return { groups: out };
    }
    if (view === 'completed') {
      const q = query.trim().toLowerCase();
      const done = todos.filter((t) => t.completed && (!q || t.title.toLowerCase().includes(q))).sort(byCompletedDesc);
      return { done };
    }
    // all / category
    const q = query.trim().toLowerCase();
    const active = [];
    const done = [];
    for (const t of todos) {
      if (priority !== 'all' && t.priority !== priority) continue;
      if (effCategory !== 'all' && t.category !== effCategory) continue;
      if (q && !t.title.toLowerCase().includes(q) && !(t.description || '').toLowerCase().includes(q)) continue;
      (t.completed ? done : active).push(t);
    }
    active.sort(SORTS[sort]);
    done.sort(sort === 'due' ? byCompletedDesc : SORTS[sort]);
    return { active, done };
  }, [view, todos, events, now, query, priority, effCategory, sort, focusIds]);

  const filtering = !!query.trim() || priority !== 'all' || (!catView && category !== 'all');
  const clearFilters = () => {
    setQuery('');
    setPriority('all');
    setCategory('all');
  };

  // ---------- header ----------
  const title = viewTitle(view);
  let subtitle = '';
  if (view === 'today') subtitle = longDateFmt.format(parseISODate(now.date));
  else if (view === 'upcoming') subtitle = 'Scheduled after today';
  else if (data.active) subtitle = `${data.active.length} open`;
  else if (data.done) subtitle = `${data.done.length} done`;

  const quickDefaults = {
    defaultDueDate: view === 'today' ? now.date : view === 'upcoming' ? addDays(now.date, 1) : '',
    defaultCategory: catView || 'personal',
  };
  const showQuick = !isPhone && view !== 'completed';
  const firstLoad = loading && todos.length === 0;

  const searchBar = (placeholder) => (
    <div className="fv-search">
      <Search size={16} strokeWidth={1.75} aria-hidden="true" />
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={placeholder}
        aria-label="Search tasks"
        enterKeyHint="search"
      />
      {query && (
        <button type="button" className="fv-icon-btn sm" aria-label="Clear search" onClick={() => setQuery('')}>
          <X size={14} strokeWidth={2} aria-hidden="true" />
        </button>
      )}
    </div>
  );

  // ---------- body ----------
  let body;
  if (firstLoad) {
    body = (
      <div className="fv-skeleton" aria-label="Loading">
        {[0, 1, 2, 3].map((i) => <div key={i} className="fv-skel-row" />)}
      </div>
    );
  } else if (view === 'today') {
    const { overdue, today, doneToday, notes } = data;
    const gToday = isWide ? [] : googleToday;
    const showNotes = !isWide && (notes.length > 0 || gToday.length > 0);
    const leftToday = todos.filter((t) => !t.completed && t.dueDate && t.dueDate <= now.date).length;
    body = (
      <>
        {review && (
          <ReviewBanner
            doneToday={progress ? progress.today.done : doneToday.length}
            left={leftToday}
            onMove={onReviewMove}
            onClose={onReviewClose}
            busy={reviewBusy}
          />
        )}
        {focusIds && (
          <FocusCard todos={todos} progress={progress} now={now} onPick={onPickTop3} onToggle={onToggle} onEdit={onEdit} />
        )}
        {showNotes && (
          <Section title="Notes & events" count={notes.length + gToday.length}>
            <ul className="fv-notes">
              {gToday.map((ev) => <GoogleRow key={`g-${ev.id}`} ev={ev} />)}
              {notes.map((ev) => <NoteRow key={ev.id} ev={ev} onEdit={onEditNote} onDelete={onDeleteNote} />)}
            </ul>
          </Section>
        )}
        {overdue.length > 0 && (
          <Section title="Overdue" count={overdue.length} tone="danger">
            {list(overdue)}
          </Section>
        )}
        {(today.length > 0 || overdue.length > 0 || showNotes) ? (
          <Section title={overdue.length || showNotes ? 'Due today' : null} count={overdue.length || showNotes ? today.length : null}>
            {today.length > 0 ? list(today, { contextDate: now.date }) : <p className="fv-muted-line">Nothing else due today.</p>}
          </Section>
        ) : (
          <Empty icon={Sun} text={focusIds && focusIds.length ? 'Nothing else due today.' : 'Nothing due today.'} />
        )}
        {doneToday.length > 0 && (
          <Collapsible label="Completed today" count={doneToday.length}>
            {list(doneToday)}
          </Collapsible>
        )}
      </>
    );
  } else if (view === 'upcoming') {
    body = data.groups.length === 0 ? (
      <Empty icon={CalendarDays} text="Nothing scheduled after today." />
    ) : (
      data.groups.map((g) => {
        const rel = dueLabel(g.date, now.date);
        const near = rel === 'Tomorrow' || /day$/.test(rel);
        const d = parseISODate(g.date);
        return (
          <Section
            key={g.date}
            title={
              <>
                <span className="fv-day-rel">{near ? rel : dayHeadFmt.format(d)}</span>
                {near && <span className="fv-day-abs fv-num">{monthDayFmt.format(d)}</span>}
              </>
            }
            action={
              <button
                type="button"
                className="fv-icon-btn sm"
                aria-label={`Add task on ${dayHeadFmt.format(d)}`}
                onClick={() => onAddTask(g.date)}
              >
                <Plus size={14} strokeWidth={2} aria-hidden="true" />
              </button>
            }
          >
            {g.notes.length > 0 && (
              <ul className="fv-notes">
                {g.notes.map((ev) => <NoteRow key={ev.id} ev={ev} onEdit={onEditNote} onDelete={onDeleteNote} />)}
              </ul>
            )}
            {g.tasks.length > 0 && list(g.tasks, { contextDate: g.date })}
          </Section>
        );
      })
    );
  } else if (view === 'completed') {
    body = (
      <>
        {todos.some((t) => t.completed) && <div className="fv-toolbar">{searchBar('Search completed…')}</div>}
        {data.done.length ? list(data.done, { completedDate: true }) : (
          <Empty icon={query ? SearchX : CircleCheck} text={query ? 'No completed tasks match.' : 'No completed tasks yet.'} />
        )}
      </>
    );
  } else {
    const { active, done } = data;
    body = (
      <>
        <div className="fv-toolbar">
          {searchBar('Search tasks…')}
          <div className="fv-filter-chips">
            <ChipSelect icon={Flag} label="Priority" value={priority} options={PRIO_FILTER} onChange={setPriority} active={priority !== 'all'} />
            {!catView && (
              <ChipSelect icon={Tag} label="Category" value={category} options={CAT_FILTER} onChange={setCategory} active={category !== 'all'} />
            )}
            <ChipSelect icon={ArrowUpDown} label="Sort" value={sort} options={SORT_OPTS} onChange={setSort} />
            {filtering && (
              <button type="button" className="fv-btn fv-btn-ghost sm" onClick={clearFilters}>Clear</button>
            )}
          </div>
        </div>
        {active.length > 0 && list(active)}
        {active.length === 0 && (
          filtering ? (
            <Empty icon={SearchX} text="No tasks match your filters.">
              <button type="button" className="fv-btn fv-btn-subtle sm" onClick={clearFilters}>Clear filters</button>
            </Empty>
          ) : (
            <Empty icon={Inbox} text={catView ? `No open ${catView} tasks.` : 'No open tasks.'} />
          )
        )}
        {done.length > 0 && (
          <Collapsible label="Completed" count={done.length}>
            {list(done, { completedDate: true })}
          </Collapsible>
        )}
      </>
    );
  }

  return (
    <div className="fv-view">
      <header className="fv-view-head">
        <div className="fv-view-titles">
          <h1 className="fv-view-title">{title}</h1>
          {subtitle && <p className="fv-view-sub fv-num">{subtitle}</p>}
        </div>
        {headerExtra}
      </header>
      {view === 'today' && !isWide && !firstLoad && <TaskStats todos={todos} now={now} compact />}
      {showQuick && (
        <QuickAdd
          today={now.date}
          {...quickDefaults}
          onCreate={onCreate}
          onDetails={onDetails}
          inputRef={quickRef}
        />
      )}
      <div className="fv-view-body">{body}</div>
    </div>
  );
};

export default memo(TaskViews);

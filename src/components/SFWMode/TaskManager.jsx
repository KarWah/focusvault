import React, { useState, useMemo, memo } from 'react';
import TaskItem from './TaskItem';
import { PRIORITIES, PRIORITY_RANK, CATEGORIES, cap, isOverdue } from './taskUtils';
import './TaskManager.css';

const SORTS = {
  due: (a, b) =>
    (a.dueDate || '9999').localeCompare(b.dueDate || '9999') ||
    (a.dueTime || '99').localeCompare(b.dueTime || '99') ||
    PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
  priority: (a, b) =>
    PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
    (a.dueDate || '9999').localeCompare(b.dueDate || '9999'),
  created: (a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''),
};

const byCompletedDesc = (a, b) => (b.completedAt || '').localeCompare(a.completedAt || '');

const TaskManager = ({ todos, now, loading, onAdd, onToggle, onEdit, onDelete }) => {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all'); // all | active | completed
  const [priority, setPriority] = useState('all');
  const [category, setCategory] = useState('all');
  const [sort, setSort] = useState('due');
  const [filtersOpen, setFiltersOpen] = useState(false); // phones
  const [showCompleted, setShowCompleted] = useState(false);

  const { active, completed } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const a = [];
    const c = [];
    for (const t of todos) {
      if (priority !== 'all' && t.priority !== priority) continue;
      if (category !== 'all' && t.category !== category) continue;
      if (q && !t.title.toLowerCase().includes(q) && !(t.description || '').toLowerCase().includes(q)) continue;
      (t.completed ? c : a).push(t);
    }
    a.sort(SORTS[sort]);
    c.sort(sort === 'due' ? byCompletedDesc : SORTS[sort]);
    return { active: a, completed: c };
  }, [todos, query, priority, category, sort]);

  const activeFilterCount = (priority !== 'all') + (category !== 'all') + (status !== 'all');
  const filtering = !!query.trim() || activeFilterCount > 0;
  const clearFilters = () => {
    setQuery('');
    setStatus('all');
    setPriority('all');
    setCategory('all');
  };

  const showActive = status !== 'completed';
  const completedInline = status === 'completed';
  const completedSection = status === 'all' && completed.length > 0;
  const visibleCount = (showActive ? active.length : 0) + (status !== 'active' ? completed.length : 0);

  const renderList = (list) => (
    <ul className="fv-task-list">
      {list.map((t) => (
        <TaskItem
          key={t.id}
          todo={t}
          overdue={isOverdue(t, now)}
          todayStr={now.date}
          onToggle={onToggle}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      ))}
    </ul>
  );

  return (
    <section className="fv-tasks" aria-labelledby="fv-tasks-title">
      <div className="fv-tasks-toolbar">
        <div className="fv-tasks-head">
          <h2 id="fv-tasks-title">
            Tasks <span className="fv-count">{active.length} open</span>
          </h2>
          <button type="button" className="fv-btn fv-btn-primary" onClick={() => onAdd('')}>
            + New task
          </button>
        </div>

        <div className="fv-tasks-search">
          <label className="sr-only" htmlFor="fv-task-search">Search tasks</label>
          <input
            id="fv-task-search"
            type="search"
            className="fv-input"
            placeholder="Search tasks…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="button"
            className="fv-btn fv-btn-secondary fv-filter-toggle"
            aria-expanded={filtersOpen}
            aria-controls="fv-task-filters"
            onClick={() => setFiltersOpen((v) => !v)}
          >
            Filters{activeFilterCount ? ` (${activeFilterCount})` : ''}
          </button>
        </div>

        <div id="fv-task-filters" className={`fv-filters${filtersOpen ? ' open' : ''}`}>
          <label className="fv-field">
            <span className="fv-label">Status</span>
            <select className="fv-select" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">All</option>
              <option value="active">Active</option>
              <option value="completed">Completed</option>
            </select>
          </label>
          <label className="fv-field">
            <span className="fv-label">Priority</span>
            <select className="fv-select" value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="all">Any</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>{cap(p)}</option>
              ))}
            </select>
          </label>
          <label className="fv-field">
            <span className="fv-label">Category</span>
            <select className="fv-select" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="all">Any</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{cap(c)}</option>
              ))}
            </select>
          </label>
          <label className="fv-field">
            <span className="fv-label">Sort by</span>
            <select className="fv-select" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="due">Due date</option>
              <option value="priority">Priority</option>
              <option value="created">Newest</option>
            </select>
          </label>
          {filtering && (
            <button type="button" className="fv-btn fv-btn-ghost fv-clear-filters" onClick={clearFilters}>
              Clear
            </button>
          )}
        </div>
      </div>

      <div className="fv-tasks-body">
        {loading && todos.length === 0 ? (
          <p className="fv-empty">Loading…</p>
        ) : todos.length === 0 ? (
          <div className="fv-empty">
            <p>No tasks yet.</p>
            <button type="button" className="fv-btn fv-btn-primary" onClick={() => onAdd('')}>
              Add your first task
            </button>
          </div>
        ) : visibleCount === 0 ? (
          <div className="fv-empty">
            <p>{filtering ? 'No tasks match your filters.' : 'All done! 🎉'}</p>
            {filtering && (
              <button type="button" className="fv-btn fv-btn-secondary" onClick={clearFilters}>
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <>
            {showActive && active.length > 0 && renderList(active)}
            {showActive && active.length === 0 && !filtering && (
              <p className="fv-empty-small fv-all-done">All open tasks done 🎉</p>
            )}
            {completedInline && renderList(completed)}
            {completedSection && (
              <div className="fv-completed">
                <button
                  type="button"
                  className="fv-completed-toggle"
                  aria-expanded={showCompleted}
                  onClick={() => setShowCompleted((v) => !v)}
                >
                  <span className={`fv-caret${showCompleted ? ' open' : ''}`} aria-hidden="true">▸</span>
                  Completed ({completed.length})
                </button>
                {showCompleted && renderList(completed)}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
};

export default memo(TaskManager);

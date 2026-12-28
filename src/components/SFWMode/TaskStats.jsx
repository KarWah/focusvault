import React, { memo, useMemo } from 'react';
import { isOverdue } from './taskUtils';
import './TaskStats.css';

const TaskStats = ({ todos, now }) => {
  const s = useMemo(() => {
    let completed = 0;
    let overdue = 0;
    let today = 0;
    for (const t of todos) {
      if (t.completed) completed += 1;
      else {
        if (isOverdue(t, now)) overdue += 1;
        if (t.dueDate === now.date) today += 1;
      }
    }
    const total = todos.length;
    return {
      total,
      completed,
      active: total - completed,
      overdue,
      today,
      rate: total ? Math.round((completed / total) * 100) : 0,
    };
  }, [todos, now]);

  return (
    <section className="fv-stats" aria-label="Task statistics">
      <h3 className="fv-stats-title">Overview</h3>
      <dl className="fv-stats-grid">
        <div className="fv-stat">
          <dt>Active</dt>
          <dd>{s.active}</dd>
        </div>
        <div className="fv-stat">
          <dt>Due today</dt>
          <dd>{s.today}</dd>
        </div>
        <div className={`fv-stat${s.overdue ? ' warn' : ''}`}>
          <dt>Overdue</dt>
          <dd>{s.overdue}</dd>
        </div>
        <div className="fv-stat">
          <dt>Done</dt>
          <dd>{s.completed}</dd>
        </div>
      </dl>
      <div className="fv-progress">
        <div
          className="fv-progress-bar"
          role="progressbar"
          aria-valuenow={s.rate}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Completion"
        >
          <div className="fv-progress-fill" style={{ width: `${s.rate}%` }} />
        </div>
        <span className="fv-progress-text">
          {s.rate}% of {s.total} completed
        </span>
      </div>
    </section>
  );
};

export default memo(TaskStats);

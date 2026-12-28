import React, { memo, useMemo } from 'react';
import { isOverdue } from './taskUtils';

/** Progress summary. compact = one line + thin bar (phone Today); otherwise a small grid (side panel). */
const TaskStats = ({ todos, now, compact }) => {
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
    return { total, completed, active: total - completed, overdue, today, rate: total ? Math.round((completed / total) * 100) : 0 };
  }, [todos, now]);

  const bar = (
    <div className="fv-progress" role="progressbar" aria-valuenow={s.rate} aria-valuemin={0} aria-valuemax={100} aria-label="Tasks completed">
      <div className="fv-progress-fill" style={{ transform: `scaleX(${s.rate / 100})` }} />
    </div>
  );

  if (compact) {
    if (!s.total) return null;
    return (
      <div className="fv-stats-compact fv-num">
        <span>{s.active} open</span>
        {s.overdue > 0 && <span className="danger">{s.overdue} overdue</span>}
        <span>{s.rate}% done</span>
        {bar}
      </div>
    );
  }

  return (
    <section className="fv-stats" aria-label="Overview">
      <dl className="fv-stats-grid fv-num">
        <div><dt>Open</dt><dd>{s.active}</dd></div>
        <div><dt>Today</dt><dd>{s.today}</dd></div>
        <div className={s.overdue ? 'danger' : ''}><dt>Overdue</dt><dd>{s.overdue}</dd></div>
        <div><dt>Done</dt><dd>{s.completed}</dd></div>
      </dl>
      {bar}
      <p className="fv-stats-note fv-num">{s.rate}% of {s.total} completed</p>
    </section>
  );
};

export default memo(TaskStats);

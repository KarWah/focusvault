import React from 'react';
import { isAfter, startOfToday, parseISO } from 'date-fns';
import './TaskStats.css';

const TaskStats = ({ todos }) => {
  const completed = todos.filter(t => t.completed).length;
  const active = todos.filter(t => !t.completed).length;
  const today = startOfToday();
  const overdue = todos.filter(t => {
    if (!t.dueDate || t.completed) return false;
    try {
      return isAfter(today, parseISO(t.dueDate));
    } catch {
      return false;
    }
  }).length;

  const completionRate = todos.length > 0 ? Math.round((completed / todos.length) * 100) : 0;

  return (
    <div className="task-stats">
      <h3>Statistics</h3>
      <div className="stats-grid">
        <div className="stat-item">
          <span className="stat-value">{todos.length}</span>
          <span className="stat-label">Total</span>
        </div>
        <div className="stat-item">
          <span className="stat-value">{active}</span>
          <span className="stat-label">Active</span>
        </div>
        <div className="stat-item">
          <span className="stat-value">{completed}</span>
          <span className="stat-label">Completed</span>
        </div>
        <div className="stat-item">
          <span className="stat-value" style={{ color: overdue > 0 ? 'var(--error-color)' : 'inherit' }}>
            {overdue}
          </span>
          <span className="stat-label">Overdue</span>
        </div>
      </div>
      <div className="completion-rate">
        <div className="completion-rate-bar">
          <div
            className="completion-rate-fill"
            style={{ width: `${completionRate}%` }}
          />
        </div>
        <span className="completion-rate-text">{completionRate}% Completed</span>
      </div>
    </div>
  );
};

export default TaskStats;

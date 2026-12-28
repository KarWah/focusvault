import React, { memo } from 'react';
import { cap, dueLabel } from './taskUtils';

const TaskItem = ({ todo, overdue, todayStr, onToggle, onEdit, onDelete }) => {
  const due = todo.dueDate ? dueLabel(todo.dueDate, todayStr) : '';
  return (
    <li className={`fv-task prio-${todo.priority}${todo.completed ? ' done' : ''}${overdue ? ' overdue' : ''}`}>
      <label className="fv-check-hit">
        <input
          type="checkbox"
          className="fv-check"
          checked={todo.completed}
          onChange={() => onToggle(todo)}
          aria-label={`Mark "${todo.title}" ${todo.completed ? 'not done' : 'done'}`}
        />
      </label>

      <div className="fv-task-body">
        <button type="button" className="fv-task-title" onClick={() => onEdit(todo)}>
          {todo.title}
        </button>
        {todo.description && <p className="fv-task-desc">{todo.description}</p>}
        <div className="fv-task-meta">
          <span className={`fv-chip fv-chip-prio prio-${todo.priority}`}>{cap(todo.priority)}</span>
          {todo.category && <span className="fv-chip">{cap(todo.category)}</span>}
          {due && (
            <span className={`fv-chip fv-chip-due${overdue ? ' overdue' : ''}`}>
              {overdue ? 'Overdue · ' : ''}
              {due}
              {todo.dueTime ? ` ${todo.dueTime}` : ''}
            </span>
          )}
        </div>
      </div>

      <div className="fv-task-actions">
        <button
          type="button"
          className="fv-icon-btn"
          aria-label={`Edit "${todo.title}"`}
          onClick={() => onEdit(todo)}
        >
          ✎
        </button>
        <button
          type="button"
          className="fv-icon-btn danger"
          aria-label={`Delete "${todo.title}"`}
          onClick={() => onDelete(todo)}
        >
          ×
        </button>
      </div>
    </li>
  );
};

export default memo(TaskItem);

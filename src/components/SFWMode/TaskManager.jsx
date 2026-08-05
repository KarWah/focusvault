import React, { useState } from 'react';
import './TaskManager.css';

const TaskManager = ({ todos, allTodos, onCreateTodo, onUpdateTodo, onDeleteTodo }) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    priority: 'medium',
    category: 'personal',
    dueDate: '',
    dueTime: '',
  });
  const [dateInput, setDateInput] = useState('');

  // Format date as YY/MM/DD (from YYYY-MM-DD string)
  const formatDateDisplay = (isoDate) => {
    if (!isoDate) return '';
    // Parse directly from string to avoid timezone issues
    const [year, month, day] = isoDate.split('-');
    const yy = year.slice(-2);
    return `${yy}/${month}/${day}`;
  };

  // Parse YY/MM/DD to ISO format
  const handleDateInput = (value) => {
    setDateInput(value);
    const match = value.match(/^(\d{2})\/(\d{2})\/(\d{2})$/);
    if (match) {
      const [, yy, mm, dd] = match;
      const year = 2000 + parseInt(yy);
      setFormData(prev => ({ ...prev, dueDate: `${year}-${mm}-${dd}` }));
    } else if (value === '') {
      setFormData(prev => ({ ...prev, dueDate: '' }));
    }
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!formData.title.trim()) return;

    if (editingId) {
      onUpdateTodo(editingId, formData);
      setEditingId(null);
    } else {
      onCreateTodo(formData);
    }

    setFormData({
      title: '',
      description: '',
      priority: 'medium',
      category: 'personal',
      dueDate: '',
      dueTime: '',
    });
    setDateInput('');
    setShowAddForm(false);
  };

  const handleEdit = (todo) => {
    setFormData({
      title: todo.title,
      description: todo.description || '',
      priority: todo.priority,
      category: todo.category || 'personal',
      dueDate: todo.dueDate || '',
      dueTime: todo.dueTime || '',
    });
    setDateInput(formatDateDisplay(todo.dueDate));
    setEditingId(todo.id);
    setShowAddForm(true);
  };

  const handleCancel = () => {
    setFormData({
      title: '',
      description: '',
      priority: 'medium',
      category: 'personal',
      dueDate: '',
      dueTime: '',
    });
    setDateInput('');
    setEditingId(null);
    setShowAddForm(false);
  };

  const handleToggleComplete = (todo) => {
    onUpdateTodo(todo.id, { completed: !todo.completed });
  };

  const getPriorityColor = (priority) => {
    const colors = {
      urgent: '#ef4444',
      high: '#f59e0b',
      medium: '#3b82f6',
      low: '#6b7280',
    };
    return colors[priority] || colors.medium;
  };

  return (
    <div className="task-manager">
      <div className="task-manager-header">
        <h2>Tasks ({todos.length})</h2>
        <button
          className="add-task-btn"
          onClick={() => setShowAddForm(!showAddForm)}
        >
          {showAddForm ? 'Cancel' : '+ Add Task'}
        </button>
      </div>

      {showAddForm && (
        <form className="task-form" onSubmit={handleSubmit}>
          <input
            type="text"
            name="title"
            placeholder="Task title"
            value={formData.title}
            onChange={handleInputChange}
            className="task-input-title"
            autoFocus
            required
          />

          <textarea
            name="description"
            placeholder="Description (optional)"
            value={formData.description}
            onChange={handleInputChange}
            className="task-textarea"
            rows="3"
          />

          <div className="task-form-row">
            <select
              name="priority"
              value={formData.priority}
              onChange={handleInputChange}
              className="task-select"
            >
              <option value="low">Low Priority</option>
              <option value="medium">Medium Priority</option>
              <option value="high">High Priority</option>
              <option value="urgent">Urgent</option>
            </select>

            <select
              name="category"
              value={formData.category}
              onChange={handleInputChange}
              className="task-select"
            >
              <option value="work">Work</option>
              <option value="personal">Personal</option>
              <option value="shopping">Shopping</option>
              <option value="health">Health</option>
              <option value="other">Other</option>
            </select>
          </div>

          <div className="task-form-row">
            <input
              type="text"
              value={dateInput}
              onChange={e => handleDateInput(e.target.value)}
              className="task-date-input"
              placeholder="YY/MM/DD"
              maxLength={8}
            />
            <input
              type="time"
              name="dueTime"
              value={formData.dueTime}
              onChange={handleInputChange}
              className="task-time-input"
            />
          </div>

          <div className="task-form-actions">
            <button type="button" onClick={handleCancel} className="btn-cancel">
              Cancel
            </button>
            <button type="submit" className="btn-save">
              {editingId ? 'Update Task' : 'Create Task'}
            </button>
          </div>
        </form>
      )}

      <div className="tasks-list">
        {todos.length === 0 ? (
          <div className="empty-state">
            <p>No tasks found</p>
            <p className="empty-state-subtitle">
              {allTodos.length > 0
                ? 'Try adjusting your filters'
                : 'Create your first task to get started'}
            </p>
          </div>
        ) : (
          todos.map((todo) => (
            <div
              key={todo.id}
              className={`task-item ${todo.completed ? 'task-completed' : ''}`}
            >
              <div className="task-main">
                <input
                  type="checkbox"
                  checked={todo.completed}
                  onChange={() => handleToggleComplete(todo)}
                  className="task-checkbox"
                />
                <div className="task-content">
                  <h3 className="task-title">{todo.title}</h3>
                  {todo.description && (
                    <p className="task-description">{todo.description}</p>
                  )}
                  <div className="task-meta">
                    <span
                      className="task-priority"
                      style={{ backgroundColor: getPriorityColor(todo.priority) }}
                    >
                      {todo.priority}
                    </span>
                    {todo.category && (
                      <span className="task-category">{todo.category}</span>
                    )}
                    {todo.dueDate && (
                      <span className="task-due-date">
                        Due: {formatDateDisplay(todo.dueDate)}
                        {todo.dueTime && ` ${todo.dueTime}`}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="task-actions">
                <button
                  onClick={() => handleEdit(todo)}
                  className="task-edit-btn"
                  title="Edit task"
                >
                  Edit
                </button>
                <button
                  onClick={() => {
                    if (confirm('Are you sure you want to delete this task?')) {
                      onDeleteTodo(todo.id);
                    }
                  }}
                  className="task-delete-btn"
                  title="Delete task"
                >
                  Delete
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default TaskManager;

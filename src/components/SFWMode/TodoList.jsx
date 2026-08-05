import React, { useState, useEffect, useCallback } from 'react';
import Calendar from 'react-calendar';
import { format, isSameDay } from 'date-fns';
import TaskManager from './TaskManager';
import TaskStats from './TaskStats';
import CalendarModal from './CalendarModal';
import NotificationSettings from './NotificationSettings';
import 'react-calendar/dist/Calendar.css';
import './TodoList.css';

const TodoList = () => {
  const [todos, setTodos] = useState([]);
  const [events, setEvents] = useState([]);
  const [filteredTodos, setFilteredTodos] = useState([]);
  
  // Default to today
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [showCalendarModal, setShowCalendarModal] = useState(false);
  const [showNotificationSettings, setShowNotificationSettings] = useState(false);
  
  // Derived state for the "Day Overview" panel
  const [dayTasks, setDayTasks] = useState([]);
  const [dayEvents, setDayEvents] = useState([]);

  // --- 1. Notification Logic (Defined first to avoid ReferenceErrors) ---
  const checkNotifications = useCallback((currentEvents, currentTodos) => {
    // Guard: Skip if Notification API is not available (e.g., Telegram WebView)
    if (typeof Notification === 'undefined') return;

    // Defensive: Ensure we have arrays
    if (!Array.isArray(currentEvents) || !Array.isArray(currentTodos)) return;

    const now = new Date();
    const todayStr = format(now, 'yyyy-MM-dd');
    const currentTimeMinutes = now.getHours() * 60 + now.getMinutes();

    // Check Calendar Events (Notes, Deadlines, Birthdays)
    currentEvents.forEach(event => {
      // Only proceed if notification is enabled for this event
      if (event.notify) {
        // Check if the date matches TODAY
        if (event.date === todayStr) {
          let shouldNotify = false;

          // If a specific time is set, check against current time
          if (event.notifyTime) {
            const [eventHour, eventMinute] = event.notifyTime.split(':').map(Number);
            const eventTimeMinutes = eventHour * 60 + eventMinute;

            // Trigger if current time is equal to or past the set time
            if (currentTimeMinutes >= eventTimeMinutes) {
              shouldNotify = true;
            }
          } else {
            // If no time set (all day), notify immediately on load
            shouldNotify = true;
          }

          if (shouldNotify) {
            // Prevent duplicate notifications using session storage
            const notificationId = `notif_${event.id}_${todayStr}`;
            if (!sessionStorage.getItem(notificationId)) {
              new Notification(`📅 ${event.type.toUpperCase()}: ${event.title}`, {
                body: event.notifyTime ? `Time: ${event.notifyTime}` : 'All day event',
              });
              // Mark as sent so it doesn't trigger again this session
              sessionStorage.setItem(notificationId, 'sent');
            }
          }
        }
      }
    });

    // Check Task Deadlines (Simple check for tasks due today)
    currentTodos.forEach(todo => {
      if (todo.dueDate === todayStr && !todo.completed) {
        const taskId = `task_${todo.id}_${todayStr}`;
        if (!sessionStorage.getItem(taskId)) {
           new Notification(`Tasks Due Today`, {
            body: `Don't forget: ${todo.title}`
          });
          sessionStorage.setItem(taskId, 'sent');
        }
      }
    });
  }, []);

  // --- 2. Data Loading ---
  const loadData = useCallback(async () => {
    try {
      const [allTodos, allEvents] = await Promise.all([
        window.api.todo.getAll(),
        window.api.calendar.getEvents()
      ]);

      // Defensive: Ensure we always set arrays (handle error responses)
      const todosArray = Array.isArray(allTodos) ? allTodos : [];
      const eventsArray = Array.isArray(allEvents) ? allEvents : [];

      setTodos(todosArray);
      setEvents(eventsArray);

      // Check notifications immediately after loading new data
      checkNotifications(eventsArray, todosArray);
    } catch (error) {
      console.error('Failed to load data:', error);
      // Set empty arrays on error to prevent crashes
      setTodos([]);
      setEvents([]);
    }
  }, [checkNotifications]);

  // --- 3. Effects ---

  // Initial Setup: Permissions, Load Data, Start Interval
  useEffect(() => {
    // Request Notification Permission on startup (only if available)
    if (typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
      Notification.requestPermission();
    }

    loadData();
    
    // Check for notifications every 60 seconds
    const interval = setInterval(() => {
      // We pass the current state (todos/events) to the checker
      // Note: In a real closure, we might need refs, but re-fetching ensures freshness
      loadData(); 
    }, 60000); 

    return () => clearInterval(interval);
  }, [loadData]);

  // Update the "Day Overview" whenever date, todos, or events change
  useEffect(() => {
    const dateStr = format(selectedDate, 'yyyy-MM-dd');
    setDayTasks(todos.filter(t => t.dueDate === dateStr));
    setDayEvents(events.filter(e => e.date === dateStr));
  }, [selectedDate, todos, events]);

  // --- 4. Handlers ---

  const handleDateClick = (date) => {
    setSelectedDate(date);
  };

  const handleEventSave = async (eventData) => {
    await window.api.calendar.createEvent(eventData);
    loadData();
    setShowCalendarModal(false);
  };

  const handleEventDelete = async (id) => {
    await window.api.calendar.deleteEvent(id);
    loadData();
  };

  // --- 5. Render Helpers ---

  const tileContent = ({ date, view }) => {
    if (view === 'month') {
      const dateStr = format(date, 'yyyy-MM-dd');
      const hasTask = todos.some(t => t.dueDate === dateStr && !t.completed);
      const hasEvent = events.some(e => e.date === dateStr);
      
      if (hasTask || hasEvent) {
        return (
          <div className="calendar-indicators">
            {hasTask && <span className="dot task-dot" />}
            {hasEvent && <span className="dot event-dot" />}
          </div>
        );
      }
    }
    return null;
  };

  return (
    <div className="todo-dashboard">
      {/* --- LEFT SIDEBAR --- */}
      <aside className="dashboard-sidebar">
        <div className="app-brand">
          <h1>FocusVault</h1>
          <p>Productivity & Secure Storage</p>
        </div>

        <Calendar
          onChange={handleDateClick}
          value={selectedDate}
          tileContent={tileContent}
          className="sleek-calendar"
          prev2Label={null}
          next2Label={null}
        />

        <TaskStats todos={todos} />

        <button
          className="settings-btn"
          onClick={() => setShowNotificationSettings(true)}
        >
          Notifications
        </button>
      </aside>

      {/* --- MAIN CONTENT AREA --- */}
      <main className="dashboard-main">
        
        {/* 1. Day Overview Panel (The "Preview Window") */}
        <section className="day-overview">
          <div className="day-header">
            <h2>{format(selectedDate, 'EEEE, MMMM do')}</h2>
            <div className="day-actions">
               <button className="sleek-btn primary" onClick={() => setShowCalendarModal(true)}>
                 + Add Note
               </button>
            </div>
          </div>

          <div className="day-content-grid">
            {/* Column 1: Events/Notes */}
            <div className="day-section">
              <h4>Notes & Events</h4>
              {dayEvents.length === 0 ? (
                <p className="empty-day-text">No notes for this day.</p>
              ) : (
                dayEvents.map(event => (
                  <div key={event.id} className={`note-card type-${event.type}`}>
                    <span>
                      {event.type === 'birthday' ? '🎂 ' : event.type === 'deadline' ? '⚠️ ' : '📝 '} 
                      {event.title}
                      {event.notifyTime && <span style={{opacity: 0.6, fontSize: '0.8em', marginLeft: '8px'}}>({event.notifyTime})</span>}
                    </span>
                    <button onClick={() => handleEventDelete(event.id)} className="delete-note-day-btn">×</button>
                  </div>
                ))
              )}
            </div>

            {/* Column 2: Tasks Due */}
            <div className="day-section">
              <h4>Tasks Due Today</h4>
              {dayTasks.length === 0 ? (
                <p className="empty-day-text">No tasks scheduled.</p>
              ) : (
                dayTasks.map(task => (
                  <div key={task.id} className="note-card" style={{borderLeft: '3px solid var(--warning-color)'}}>
                    <span style={{textDecoration: task.completed ? 'line-through' : 'none'}}>
                      {task.title}
                    </span>
                    <span style={{fontSize: '0.8rem', color: 'var(--text-tertiary)'}}>
                      {task.priority}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        {/* 2. Full Task Manager (Bottom) */}
        <div className="tasks-content">
          <TaskManager
            todos={todos} 
            allTodos={todos}
            onCreateTodo={async (t) => { await window.api.todo.create(t); loadData(); }}
            onUpdateTodo={async (id, u) => { await window.api.todo.update(id, u); loadData(); }}
            onDeleteTodo={async (id) => { await window.api.todo.delete(id); loadData(); }}
          />
        </div>
      </main>

      {/* Modal for Creating Notes */}
      {showCalendarModal && (
        <CalendarModal
          date={selectedDate}
          events={events}
          onClose={() => setShowCalendarModal(false)}
          onSave={handleEventSave}
          onDelete={handleEventDelete}
        />
      )}

      {/* Notification Settings Modal */}
      {showNotificationSettings && (
        <NotificationSettings onClose={() => setShowNotificationSettings(false)} />
      )}
    </div>
  );
};

export default TodoList;
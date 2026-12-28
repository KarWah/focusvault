// Shared helpers/constants for the todo side. Dates are local 'YYYY-MM-DD' strings.

export const PRIORITIES = ['urgent', 'high', 'medium', 'low'];
export const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };
export const CATEGORIES = ['work', 'personal', 'shopping', 'health', 'other'];
export const EVENT_TYPES = [
  { value: 'note', label: 'Note', icon: '📝' },
  { value: 'birthday', label: 'Birthday', icon: '🎂' },
  { value: 'deadline', label: 'Deadline', icon: '⚠️' },
];

export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

const pad = (n) => String(n).padStart(2, '0');

export function toISODate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function toHHMM(d) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// 'YYYY-MM-DD' -> local Date (no UTC shift)
export function parseISODate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// now = { date:'YYYY-MM-DD', time:'HH:MM' }
export function isOverdue(todo, now) {
  if (todo.completed || !todo.dueDate) return false;
  if (todo.dueDate < now.date) return true;
  return todo.dueDate === now.date && !!todo.dueTime && todo.dueTime < now.time;
}

const shortFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const shortFmtYear = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

// Human label for a due date relative to today.
export function dueLabel(dueDate, todayStr) {
  if (!dueDate) return '';
  if (dueDate === todayStr) return 'Today';
  const today = parseISODate(todayStr);
  const d = parseISODate(dueDate);
  const diff = Math.round((d - today) / 86400000);
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return d.getFullYear() === today.getFullYear() ? shortFmt.format(d) : shortFmtYear.format(d);
}

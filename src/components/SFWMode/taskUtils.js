// Shared helpers/constants for the todo side. Dates are local 'YYYY-MM-DD' strings.
import { StickyNote, Cake, Flag } from 'lucide-react';

export const PRIORITIES = ['urgent', 'high', 'medium', 'low'];
export const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };
export const CATEGORIES = ['work', 'personal', 'shopping', 'health', 'other'];
export const EVENT_TYPES = [
  { value: 'note', label: 'Note', Icon: StickyNote },
  { value: 'birthday', label: 'Birthday', Icon: Cake },
  { value: 'deadline', label: 'Deadline', Icon: Flag },
];
export const eventType = (type) => EVENT_TYPES.find((t) => t.value === type) || EVENT_TYPES[0];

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

export function addDays(iso, n) {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

// now = { date:'YYYY-MM-DD', time:'HH:MM' }
export function isOverdue(todo, now) {
  if (todo.completed || !todo.dueDate) return false;
  if (todo.dueDate < now.date) return true;
  return todo.dueDate === now.date && !!todo.dueTime && todo.dueTime < now.time;
}

const shortFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const shortFmtYear = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const weekdayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long' });
export const longDateFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
export const dayHeadFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

// Human label for a due date relative to today.
export function dueLabel(dueDate, todayStr) {
  if (!dueDate) return '';
  if (dueDate === todayStr) return 'Today';
  const today = parseISODate(todayStr);
  const d = parseISODate(dueDate);
  const diff = Math.round((d - today) / 86400000);
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff > 1 && diff < 7) return weekdayFmt.format(d);
  return d.getFullYear() === today.getFullYear() ? shortFmt.format(d) : shortFmtYear.format(d);
}

// Sort comparators shared by the views.
export const byDue = (a, b) =>
  (a.dueDate || '9999').localeCompare(b.dueDate || '9999') ||
  (a.dueTime || '99').localeCompare(b.dueTime || '99') ||
  PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
export const byPriority = (a, b) =>
  PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
  (a.dueDate || '9999').localeCompare(b.dueDate || '9999');
export const byCreated = (a, b) => (b.createdAt || '').localeCompare(a.createdAt || '');
export const byCompletedDesc = (a, b) => (b.completedAt || '').localeCompare(a.completedAt || '');
export const SORTS = { due: byDue, priority: byPriority, created: byCreated };

import React, { memo, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { toISODate, parseISODate } from './taskUtils';

const monthFmt = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const dayLabelFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
// Monday-first weekday initials (2024-01-01 was a Monday).
const WEEKDAYS = Array.from({ length: 7 }, (_, i) =>
  new Intl.DateTimeFormat(undefined, { weekday: 'narrow' }).format(new Date(2024, 0, 1 + i))
);

/** Small month grid. Dots: accent = open tasks due, neutral = notes/events. */
const MiniCalendar = ({ value, today, onChange, taskDates, eventDates }) => {
  const [view, setView] = useState(() => {
    const d = parseISODate(value);
    return { y: d.getFullYear(), m: d.getMonth() };
  });

  // Follow the selected date when it moves to another month (e.g. "Today" button).
  useEffect(() => {
    const d = parseISODate(value);
    setView((v) => (v.y === d.getFullYear() && v.m === d.getMonth() ? v : { y: d.getFullYear(), m: d.getMonth() }));
  }, [value]);

  const cells = useMemo(() => {
    const first = new Date(view.y, view.m, 1);
    const offset = (first.getDay() + 6) % 7; // Monday-first
    const start = new Date(view.y, view.m, 1 - offset);
    const weeks = Math.ceil((offset + new Date(view.y, view.m + 1, 0).getDate()) / 7);
    return Array.from({ length: weeks * 7 }, (_, i) => {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      return { iso: toISODate(d), day: d.getDate(), out: d.getMonth() !== view.m, date: d };
    });
  }, [view]);

  const shift = (n) => setView((v) => {
    const d = new Date(v.y, v.m + n, 1);
    return { y: d.getFullYear(), m: d.getMonth() };
  });

  return (
    <div className="fv-cal">
      <div className="fv-cal-head">
        <span className="fv-cal-month">{monthFmt.format(new Date(view.y, view.m, 1))}</span>
        <div className="fv-cal-nav">
          <button type="button" className="fv-icon-btn sm" onClick={() => shift(-1)} aria-label="Previous month">
            <ChevronLeft size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button type="button" className="fv-icon-btn sm" onClick={() => shift(1)} aria-label="Next month">
            <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="fv-cal-grid" role="grid">
        {WEEKDAYS.map((w, i) => (
          <span key={i} className="fv-cal-wd" aria-hidden="true">{w}</span>
        ))}
        {cells.map((c) => {
          const t = taskDates.has(c.iso);
          const e = eventDates.has(c.iso);
          const cls = `fv-cal-day${c.out ? ' out' : ''}${c.iso === today ? ' today' : ''}${c.iso === value ? ' selected' : ''}`;
          return (
            <button
              key={c.iso}
              type="button"
              className={cls}
              onClick={() => onChange(c.iso)}
              aria-pressed={c.iso === value}
              aria-label={dayLabelFmt.format(c.date) + (t ? ', tasks due' : '') + (e ? ', has notes' : '')}
            >
              <span className="fv-num">{c.day}</span>
              {(t || e) && (
                <span className="fv-cal-dots" aria-hidden="true">
                  {t && <i className="t" />}
                  {e && <i className="e" />}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default memo(MiniCalendar);

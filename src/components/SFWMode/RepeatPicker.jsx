import React, { useState } from 'react';
import { X } from 'lucide-react';
import { summarize, nextAfter, WEEKDAY_NARROW, WEEKDAY_SHORT } from './recurrenceUtils';
import { dueLabel } from './taskUtils';

const WEEKDAYS = [1, 2, 3, 4, 5];
const MODES = [
  ['never', 'Never'], ['daily', 'Daily'], ['weekdays', 'Weekdays'], ['weekly', 'Weekly'],
  ['monthly', 'Monthly'], ['yearly', 'Yearly'], ['custom', 'Custom'],
];
const UNITS = [['daily', 'days'], ['weekly', 'weeks'], ['monthly', 'months'], ['yearly', 'years']];
const dowOf = (iso) => new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)).getDay();

function modeOf(rec) {
  if (!rec) return 'never';
  const n = rec.interval || 1;
  if (n !== 1) return 'custom';
  if (rec.freq === 'weekly') {
    const wd = rec.weekdays || [];
    if (wd.length === 5 && WEEKDAYS.every((d) => wd.includes(d))) return 'weekdays';
    return 'weekly';
  }
  return rec.freq;
}

/**
 * Controlled repeat editor. value: Recurrence|null, onChange(Recurrence|null).
 * anchor: the (planned) first date, used for defaults and the summary. `modes` limits the presets.
 */
const RepeatPicker = ({ value, onChange, anchor, today, modes }) => {
  const mode = modeOf(value);
  const [custom, setCustom] = useState(mode === 'custom');
  const shown = custom && mode !== 'never' ? 'custom' : mode;
  const until = value && value.until ? value.until : '';
  const withUntil = (rec) => (rec && until ? { ...rec, until } : rec);
  const anchorDow = anchor ? dowOf(anchor) : new Date().getDay();

  const pick = (m) => {
    setCustom(m === 'custom');
    if (m === 'never') return onChange(null);
    if (m === 'daily') return onChange(withUntil({ freq: 'daily', interval: 1 }));
    if (m === 'weekdays') return onChange(withUntil({ freq: 'weekly', interval: 1, weekdays: WEEKDAYS }));
    if (m === 'weekly') return onChange(withUntil({ freq: 'weekly', interval: 1, weekdays: [anchorDow] }));
    if (m === 'monthly') return onChange(withUntil({ freq: 'monthly', interval: 1 }));
    if (m === 'yearly') return onChange(withUntil({ freq: 'yearly', interval: 1 }));
    // custom: keep the current rule if any, else every 2 days
    return onChange(value ? { ...value } : { freq: 'daily', interval: 2 });
  };

  const setEvery = (n) => {
    const interval = Math.max(1, Math.min(999, Number(n) || 1));
    onChange({ ...value, interval });
  };
  const setUnit = (freq) => {
    const next = { freq, interval: value.interval || 1 };
    if (freq === 'weekly') next.weekdays = [anchorDow];
    onChange(withUntil(next));
  };
  const toggleDay = (d) => {
    const cur = value.weekdays && value.weekdays.length ? value.weekdays : [anchorDow];
    const set = cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].sort((a, b) => a - b);
    if (!set.length) return;
    onChange({ ...value, weekdays: set });
  };
  const setUntil = (u) => {
    const { until: _drop, ...rest } = value;
    onChange(u ? { ...rest, until: u } : rest);
  };

  const showDays = value && value.freq === 'weekly' && shown !== 'weekdays';
  const days = value && value.weekdays && value.weekdays.length ? value.weekdays : [anchorDow];
  const next = value && anchor ? nextAfter(value, anchor, anchor) : null;
  const available = modes ? MODES.filter(([m]) => modes.includes(m)) : MODES;

  return (
    <div className="fv-repeat">
      <div className="fv-seg-wrap" role="radiogroup" aria-label="Repeat">
        {available.map(([m, label]) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={shown === m}
            className={`fv-pill${shown === m ? ' on' : ''}`}
            onClick={() => pick(m)}
          >
            {label}
          </button>
        ))}
      </div>

      {value && shown === 'custom' && (
        <div className="fv-repeat-row">
          <span className="fv-repeat-word">Every</span>
          <input
            type="number"
            className="fv-input fv-num fv-repeat-n"
            min={1}
            max={999}
            value={value.interval || 1}
            onChange={(e) => setEvery(e.target.value)}
            aria-label="Interval"
          />
          <div className="fv-seg" role="radiogroup" aria-label="Unit">
            {UNITS.map(([f, label]) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={value.freq === f}
                className={`fv-seg-btn${value.freq === f ? ' on' : ''}`}
                onClick={() => setUnit(f)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {showDays && (
        <div className="fv-repeat-row fv-weekdays" role="group" aria-label="On these days">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <button
              key={d}
              type="button"
              className={`fv-daychip${days.includes(d) ? ' on' : ''}`}
              aria-pressed={days.includes(d)}
              aria-label={WEEKDAY_SHORT[d]}
              title={WEEKDAY_SHORT[d]}
              onClick={() => toggleDay(d)}
            >
              {WEEKDAY_NARROW[d]}
            </button>
          ))}
        </div>
      )}

      {value && (
        <div className="fv-repeat-row">
          <span className="fv-repeat-word">Ends</span>
          <div className="fv-clearable">
            <input
              type="date"
              className="fv-input fv-num"
              value={until}
              min={anchor || undefined}
              onChange={(e) => setUntil(e.target.value)}
              aria-label="Repeat until"
            />
            {until && (
              <button type="button" className="fv-icon-btn sm" aria-label="Repeat forever" onClick={() => setUntil('')}>
                <X size={14} strokeWidth={2} aria-hidden="true" />
              </button>
            )}
          </div>
          {!until && <span className="fv-prop-hint">Never</span>}
        </div>
      )}

      {value && (
        <p className="fv-repeat-summary">
          {summarize(value, anchor)}
          {next && today && <span className="fv-repeat-next fv-num"> · then {dueLabel(next, today)}</span>}
        </p>
      )}
    </div>
  );
};

export default RepeatPicker;

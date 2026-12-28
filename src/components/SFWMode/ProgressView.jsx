import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, Check, Lock, ChevronRight, Sparkles } from 'lucide-react';
import { Ring } from './ProgressBits';
import { addDays, parseISODate } from './taskUtils';
import { WEEKDAY_NARROW } from './recurrenceUtils';

const cellFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const relFmt = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const MON_FIRST = [1, 2, 3, 4, 5, 6, 0];

function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return relFmt.format(-Math.round(s / 60), 'minute');
  if (s < 86400) return relFmt.format(-Math.round(s / 3600), 'hour');
  return relFmt.format(-Math.round(s / 86400), 'day');
}
// Sequential intensity buckets (single hue): 0 · 1 · 2–3 · 4–5 · 6+
const bucket = (n) => (n <= 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : n <= 5 ? 3 : 4);

const XP_RULES = [
  ['Finish a task', '5 / 10 / 15 / 20 by priority'],
  ['Planned ahead (date set 1 h+ before)', '+5'],
  ['Done on time', '+5'],
  ["Each of today's top 3", '+10'],
  ['All three of the top 3', '+25'],
  ['Give a task a date and time', '+2'],
];

const Heatmap = ({ history, today, weekStart }) => {
  const [tip, setTip] = useState(null);
  const byDate = useMemo(() => new Map(history.map((h) => [h.date, h])), [history]);
  const start = addDays(weekStart, -21);
  const weeks = [0, 1, 2, 3].map((w) => Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)));
  const totals = history.reduce((a, h) => ({ done: a.done + h.done, xp: a.xp + h.xp }), { done: 0, xp: 0 });

  return (
    <div className="fv-heat-wrap">
      <div className="fv-heat" role="grid" aria-label="Tasks completed per day, last 4 weeks" onMouseLeave={() => setTip(null)}>
        <div className="fv-heat-row fv-heat-wd" role="row" aria-hidden="true">
          {MON_FIRST.map((d) => <span key={d}>{WEEKDAY_NARROW[d]}</span>)}
        </div>
        {weeks.map((days, wi) => (
          <div key={wi} className="fv-heat-row" role="row">
            {days.map((iso) => {
              const h = byDate.get(iso);
              const future = iso > today;
              const label = future ? '' : `${cellFmt.format(parseISODate(iso))}: ${h ? h.done : 0} done, ${h ? h.xp : 0} XP`;
              return (
                <span
                  key={iso}
                  role="gridcell"
                  tabIndex={future ? -1 : 0}
                  aria-label={label || undefined}
                  className={`fv-heat-cell l${future ? 'f' : bucket(h ? h.done : 0)}${iso === today ? ' today' : ''}`}
                  onMouseEnter={(e) => !future && setTip({ iso, h, x: e.currentTarget.offsetLeft, y: e.currentTarget.offsetTop })}
                  onFocus={(e) => !future && setTip({ iso, h, x: e.currentTarget.offsetLeft, y: e.currentTarget.offsetTop })}
                  onBlur={() => setTip(null)}
                />
              );
            })}
          </div>
        ))}
        {tip && (
          <div className="fv-heat-tip" style={{ left: tip.x + 14, top: tip.y }} role="tooltip">
            <strong>{cellFmt.format(parseISODate(tip.iso))}</strong>
            <span className="fv-num">{tip.h ? tip.h.done : 0} done · {tip.h ? tip.h.xp : 0} XP</span>
          </div>
        )}
      </div>
      <div className="fv-heat-foot">
        <span className="fv-num">{totals.done} done · {totals.xp} XP in 4 weeks</span>
        <span className="fv-heat-legend" aria-hidden="true">
          Less {[0, 1, 2, 3, 4].map((l) => <i key={l} className={`fv-heat-cell l${l}`} />)} More
        </span>
      </div>
    </div>
  );
};

const ProgressView = ({ progress, onSaveSettings }) => {
  const [goal, setGoal] = useState(progress ? progress.weekly.goal : 15);
  const [showLevels, setShowLevels] = useState(false);
  const saveTimer = useRef(null);
  useEffect(() => { if (progress) setGoal(progress.weekly.goal); }, [progress && progress.weekly.goal]); // eslint-disable-line
  useEffect(() => () => clearTimeout(saveTimer.current), []);

  if (!progress) {
    return (
      <div className="fv-view">
        <header className="fv-view-head"><div className="fv-view-titles"><h1 className="fv-view-title">Progress</h1></div></header>
        <div className="fv-skeleton">{[0, 1, 2].map((i) => <div key={i} className="fv-skel-row" />)}</div>
      </div>
    );
  }

  const p = progress;
  const changeGoal = (d) => {
    const g = Math.max(1, Math.min(100, goal + d));
    setGoal(g);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => onSaveSettings({ weeklyGoal: g }), 500);
  };
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(p.weekly.weekStart, i));
  const histMap = new Map(p.history.map((h) => [h.date, h]));
  const today = p.today.date;
  const next = p.levels.find((l) => l.level === p.level + 1);
  const weekFrac = Math.min(1, p.weekly.done / Math.max(1, p.weekly.goal));
  const goalMet = p.weekly.done >= p.weekly.goal;

  return (
    <div className="fv-view fv-progress-view">
      <header className="fv-view-head">
        <div className="fv-view-titles">
          <h1 className="fv-view-title">Progress</h1>
          <p className="fv-view-sub fv-num">{p.xp.toLocaleString()} XP earned so far</p>
        </div>
      </header>

      <div className="fv-view-body">
        <div className="fv-pgrid">
          <section className="fv-pcard fv-pcard-level" aria-label="Level">
            <Ring value={p.xpForNextLevel ? p.xpIntoLevel / p.xpForNextLevel : 0} size={88} stroke={6}>
              <span className="fv-ring-big">{p.level}</span>
            </Ring>
            <div className="fv-pcard-body">
              <span className="fv-pcard-kicker">Level {p.level}</span>
              <h2 className="fv-pcard-title">{p.levelTitle}</h2>
              <span className="fv-bar lg" aria-hidden="true"><i style={{ transform: `scaleX(${p.xpIntoLevel / p.xpForNextLevel})` }} /></span>
              <p className="fv-pcard-sub fv-num">
                {p.xpForNextLevel - p.xpIntoLevel} XP to {next ? next.title : `level ${p.level + 1}`}
              </p>
            </div>
          </section>

          <section className="fv-pcard fv-pcard-week" aria-label="Weekly goal">
            <Ring value={weekFrac} size={88} stroke={6} label={`${p.weekly.done} of ${p.weekly.goal} tasks this week`}>
              {goalMet ? <Check size={26} strokeWidth={2.4} aria-hidden="true" /> : <span className="fv-ring-big">{p.weekly.done}</span>}
            </Ring>
            <div className="fv-pcard-body">
              <span className="fv-pcard-kicker">This week</span>
              <h2 className="fv-pcard-title fv-num">
                {goalMet ? 'Goal reached' : `${p.weekly.done} of ${p.weekly.goal} tasks`}
              </h2>
              <div className="fv-weekdots" aria-label={`Active on ${p.weekly.daysActive} days this week`}>
                {weekDays.map((d, i) => {
                  const h = histMap.get(d);
                  const on = h && h.done > 0;
                  return (
                    <span key={d} className={`fv-weekdot${on ? ' on' : ''}${d === today ? ' today' : ''}${d > today ? ' future' : ''}`} title={cellFmt.format(parseISODate(d))}>
                      {WEEKDAY_NARROW[MON_FIRST[i]]}
                    </span>
                  );
                })}
              </div>
              <div className="fv-goal-step">
                <span>Weekly goal</span>
                <button type="button" className="fv-icon-btn sm" onClick={() => changeGoal(-1)} aria-label="Lower weekly goal" disabled={goal <= 1}>
                  <Minus size={14} strokeWidth={2} aria-hidden="true" />
                </button>
                <span className="fv-num fv-goal-val" aria-live="polite">{goal}</span>
                <button type="button" className="fv-icon-btn sm" onClick={() => changeGoal(1)} aria-label="Raise weekly goal" disabled={goal >= 100}>
                  <Plus size={14} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            </div>
          </section>
        </div>

        <h3 className="fv-group-title">Last 4 weeks</h3>
        <section className="fv-pcard fv-pcard-heat">
          <Heatmap history={p.history} today={today} weekStart={p.weekly.weekStart} />
        </section>

        <h3 className="fv-group-title">Recent wins</h3>
        <section className="fv-pcard fv-pcard-list">
          {p.recent.length === 0 ? (
            <p className="fv-muted-line">Finish a task and it shows up here.</p>
          ) : (
            <ul className="fv-wins">
              {p.recent.map((r, i) => (
                <li key={`${r.at}-${i}`}>
                  <span className="fv-win-icon" aria-hidden="true"><Check size={12} strokeWidth={3} /></span>
                  <span className="fv-win-title">{r.title}</span>
                  <span className="fv-win-when">{ago(r.at)}</span>
                  <span className="fv-xp-pill fv-num">+{r.xp}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <h3 className="fv-group-title">Levels</h3>
        <section className="fv-pcard fv-pcard-list">
          <ul className="fv-levels">
            {p.levels.filter((l) => showLevels || Math.abs(l.level - p.level) <= 2 || (p.level <= 2 && l.level <= 5)).map((l) => {
              const reached = l.level <= p.level;
              return (
                <li key={l.level} className={`${reached ? 'reached' : ''}${l.level === p.level ? ' current' : ''}`}>
                  <span className="fv-lvl-num fv-num">{l.level}</span>
                  <span className="fv-lvl-title">{l.title}</span>
                  <span className="fv-lvl-xp fv-num">{l.xp.toLocaleString()} XP</span>
                  <span className="fv-lvl-state" aria-hidden="true">
                    {l.level === p.level ? <Sparkles size={14} strokeWidth={2} /> : reached ? <Check size={14} strokeWidth={2.2} /> : <Lock size={13} strokeWidth={2} />}
                  </span>
                </li>
              );
            })}
          </ul>
          <button type="button" className="fv-collapse-btn fv-levels-more" aria-expanded={showLevels} onClick={() => setShowLevels((v) => !v)}>
            <ChevronRight size={15} strokeWidth={2} aria-hidden="true" className={`fv-caret${showLevels ? ' open' : ''}`} />
            {showLevels ? 'Show fewer' : `All ${p.levels.length} levels`}
          </button>
        </section>

        <h3 className="fv-group-title">How XP works</h3>
        <section className="fv-pcard fv-pcard-list">
          <ul className="fv-rules">
            {XP_RULES.map(([k, v]) => (
              <li key={k}><span>{k}</span><span className="fv-num">{v}</span></li>
            ))}
          </ul>
          <p className="fv-rules-note">You never lose XP for missed tasks. There are no streaks to break: the weekly goal resets every Monday.</p>
        </section>
      </div>
    </div>
  );
};

export default memo(ProgressView);

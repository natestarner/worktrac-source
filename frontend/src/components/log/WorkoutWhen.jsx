import { useEffect, useId, useRef, useState } from 'react';
import { formatDayHeading } from '../../utils/datetime';
import { todayStr } from '../../utils/dateRange';
import DateCalendar from '../shared/DateCalendar';
import { IconChevronDown } from '../shared/icons';

// When a workout was, as rows: Day, then the times the sheet asks for (TimeField, its children). The
// one way both sheets ask it, changing a past workout (PastSessionTimes) and logging one
// (PastSessionModal).
//
// The calendar opens in place under Day and closes on a day picked. Always open, it filled a phone's
// sheet and pushed the times and Save off the end (Duet, 2026-12-25). The button that saves goes in
// `.when-foot`, which stays in view however the rest scrolls.
export default function WorkoutWhen({ date, onDateChange, workoutCounts, children }) {
  const [picking, setPicking] = useState(false);
  const calendarId = useId();
  const dayRef = useRef(null);
  const calendarRef = useRef(null);

  // On the shortest phones the calendar runs under the button at the foot, so it opens on its own day.
  useEffect(() => {
    if (picking) calendarRef.current?.querySelector('[data-selected]')?.scrollIntoView?.({ block: 'nearest' });
  }, [picking]);

  function pick(day) {
    onDateChange(day);
    setPicking(false);
    // The day tapped is gone with the calendar, so the keyboard goes back to the row that opened it.
    dayRef.current?.focus({ preventScroll: true });
  }

  return (
    <div className="when">
      <button
        ref={dayRef}
        type="button"
        className="when-row when-day"
        aria-expanded={picking}
        aria-controls={picking ? calendarId : undefined}
        onClick={() => setPicking((open) => !open)}
      >
        <span className="when-label">Day</span>
        <span className="when-value">
          {formatDayHeading(date)}
          <IconChevronDown size={18} aria-hidden="true" />
        </span>
      </button>
      {picking && (
        <div className="when-calendar" id={calendarId} ref={calendarRef}>
          <DateCalendar
            selection={{ from: date, to: date }}
            onSelectDay={pick}
            initialFocusDate={date}
            maxDate={todayStr()}
            workoutCounts={workoutCounts}
            onlyItsWeeks
          />
          {workoutCounts?.size > 0 && (
            <span className="date-cal-hint">
              <span className="date-cal-dot date-cal-dot--legend" aria-hidden="true" />
              Workout logged
            </span>
          )}
        </div>
      )}
      {children}
    </div>
  );
}

export function TimeField({ label, note, ariaLabel, describedBy, value, onChange }) {
  return (
    <label className="when-row">
      <span className="when-label">
        {label}
        {note && <span className="when-note"> · {note}</span>}
      </span>
      <input
        type="time"
        className="input when-time"
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

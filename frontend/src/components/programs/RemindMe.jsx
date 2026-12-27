import { useEffect, useState } from 'react';
import { askForReminders, remindersAllowed } from '../../lib/native';
import { DEFAULT_REMINDER, isTimeOfDay } from '../../lib/programReminders';
import { TimeField } from '../log/WorkoutWhen';
import Switch from '../shared/Switch';

// Under the training days, in the iPhone and iPad app: `time` 'HH:MM', or null for off. iOS is asked the first time
// this is turned on, and can say no at any time later, so the switch shows what will really happen.
export default function RemindMe({ time, onChange }) {
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    if (!time) return undefined;
    let stopped = false;
    remindersAllowed().then((allowed) => !stopped && setRefused(!allowed));
    return () => {
      stopped = true;
    };
  }, [time]);

  async function toggle(on) {
    if (!on) return onChange(null);
    const allowed = await askForReminders();
    setRefused(!allowed);
    return allowed && onChange(DEFAULT_REMINDER);
  }

  const on = !!time && !refused;
  return (
    <div className="when program-remind">
      <div className="when-row">
        <span className="when-label">
          Remind me
          <small aria-live="polite">{refused ? 'Notifications are off for Huddle. You can turn them on in Settings.' : 'On this device'}</small>
        </span>
        <Switch label="Remind me" checked={on} onChange={toggle} />
      </div>
      {on && <TimeField label="At" ariaLabel="Reminder time" value={time} onChange={(t) => isTimeOfDay(t) && onChange(t)} />}
    </div>
  );
}

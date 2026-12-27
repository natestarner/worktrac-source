import { useEffect, useState } from 'react';
import { useHealthSaving } from '../../hooks/useHealthSaving';
import { chooseHealthPerson } from '../../lib/healthSaving';
import { askForHealthAccess, healthAccess } from '../../lib/native';
import Card from '../shared/Card';
import Switch from '../shared/Switch';

// App settings → Apple Health (iPhone app only: `access` is 'none' everywhere else, and the page isn't
// listed). Apple Health on a phone belongs to one person, so turning one person on turns the other off.
// A setting of this phone, not of the account, so it works the same with no signal.

/** What Apple Health allows, checked again on every return to Huddle: it can be changed in the Health app. */
export function useHealthAccess() {
  const [access, setAccess] = useState('none');
  useEffect(() => {
    let stopped = false;
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      healthAccess().then((now) => !stopped && setAccess(now));
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return [access, setAccess];
}

/** The value beside "Apple Health" in the list. */
export function healthValue(access, personId, people) {
  const person = people.find((p) => p.id === personId);
  if (!person) return 'Off';
  if (access !== 'allowed') return 'Not allowed';
  return people.length === 1 ? 'On' : person.name;
}

export default function HealthSection({ people, access, onAccess }) {
  const { login, saving } = useHealthSaving();
  const [asking, setAsking] = useState(null);

  async function toggle(personId, on) {
    if (!on) {
      chooseHealthPerson(login, null);
      return;
    }
    setAsking(personId);
    const now = await askForHealthAccess();
    setAsking(null);
    onAccess(now);
    if (now === 'allowed') chooseHealthPerson(login, personId);
  }

  const alone = people.length === 1;
  return (
    <Card size="dense">
      <div style={{ ...textStyle, marginBottom: 12 }}>
        Saves each workout you finish to Apple Health, so it shows in the Health and Fitness apps too.
        {!alone && ' Apple Health on this iPhone belongs to one person, so choose whose workouts go there.'}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {people.map((person) => (
          <div key={person.id} className="settings-switch-row">
            <span className="settings-switch-label">{alone ? 'Save workouts' : person.name}</span>
            <Switch
              label={alone ? 'Save workouts to Apple Health' : `Save ${person.name}'s workouts to Apple Health`}
              checked={access === 'allowed' && saving.personId === person.id}
              onChange={(on) => toggle(person.id, on)}
              disabled={asking != null}
              pending={asking === person.id}
            />
          </div>
        ))}
      </div>
      {access === 'refused' && (
        <p role="status" style={{ ...textStyle, color: 'var(--color-text)', margin: '12px 0 0' }}>
          Huddle isn&rsquo;t allowed to save workouts. To allow it, open the Health app, tap your picture, then
          Apps, then Huddle, and turn on Workouts. Then come back here.
        </p>
      )}
      <p style={{ ...textStyle, margin: '12px 0 0' }}>
        Huddle saves the time and length of the workout, and never reads your health data. One your Apple Watch
        saved isn&rsquo;t saved again. The same permission lets your Lock Screen follow a timed routine while your
        iPhone is locked.
      </p>
    </Card>
  );
}

const textStyle = { fontSize: 14, color: 'var(--color-muted)' };

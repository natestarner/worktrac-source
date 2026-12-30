import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../api/queryKeys';
import { getAdminExplore, setAdminExploreLogin, setAdminExploreProgramShown, setAdminExploreShown } from '../../api/admin';
import { useAdminData } from '../../hooks/useAdminData';
import { useUI } from '../../context/UIContext';
import { capitalize } from '../../utils/accountVocab';
import { count } from '../../utils/programWords';
import Button from '../../components/shared/Button';
import Input from '../../components/shared/Input';
import Skeleton from '../../components/shared/Skeleton';

// Explore's shelf (Duet loop 2). One setting per environment: the Huddle login, whose own routines
// can be shown in Explore. No default: with none set, Explore is hidden for everyone. Local's is set
// by the seed; lower's is set here after a deploy; production's waits for Nate.
//
// Showing a routine or a program turns its link on (Explore cards open its shared page), and it
// must be one of that login's own. Like AdminAccounts' grant modal, this sits outside the workout
// app's gated/durable machinery by design: an online-only tool on useAdminData with a local busy flag.
export default function AdminExplore() {
  const fetchFn = useCallback(() => getAdminExplore(), []);
  const { data: loaded, loading, error } = useAdminData(fetchFn);
  const { showToast } = useUI();
  const [data, setData] = useState(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!loaded) return;
    setData(loaded);
    setEmail(loaded.loginEmail ?? '');
  }, [loaded]);

  const queryClient = useQueryClient();
  async function save(action, message) {
    setBusy(true);
    setFormError('');
    try {
      const next = await action();
      setData(next);
      setEmail(next.loginEmail ?? '');
      // This device's Explore follows at once (the server drops its own cached gallery on the same
      // change, ExploreService); everyone else's within the gallery's minute (round 1).
      queryClient.invalidateQueries({ queryKey: queryKeys.gallery() });
      showToast(message);
    } catch (err) {
      setFormError(err.message || "That didn't save.");
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} height={40} />
        ))}
      </div>
    );
  }
  if (error && !data) return <div style={{ color: 'var(--color-danger)', fontSize: 14 }}>{error}</div>;
  if (!data) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', maxWidth: 640 }}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const value = email.trim();
          save(() => setAdminExploreLogin(value), value ? 'Huddle login saved.' : 'Huddle login cleared. Explore is hidden.');
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}
      >
        <label htmlFor="explore-login" style={{ fontWeight: 700 }}>
          Huddle login
        </label>
        <p style={{ margin: 0, fontSize: 14, color: 'var(--color-muted)' }}>
          The login whose own programs and routines can be shown in Explore. Leave it empty to hide Explore.
        </p>
        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          <Input
            id="explore-login"
            type="email"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="No Huddle login"
            style={{ flex: 1 }}
          />
          <Button type="submit" disabled={busy}>
            Save login
          </Button>
        </div>
        {formError && <div style={{ color: 'var(--color-danger)', fontSize: 14 }}>{formError}</div>}
      </form>

      {data.loginEmail && (
        <>
          <Shelf
            things="programs"
            rows={data.programs}
            detail={(p) => `${count(p.weeks, 'week')} · ${count(p.workouts, 'workout')}`}
            busy={busy}
            onShow={(p, shown) => save(() => setAdminExploreProgramShown(p.id, shown), shownMessage(p, shown))}
          />
          <Shelf
            things="routines"
            rows={data.routines}
            detail={(r) => count(r.exerciseCount, 'exercise')}
            busy={busy}
            onShow={(r, shown) => save(() => setAdminExploreShown(r.id, shown), shownMessage(r, shown))}
          />
        </>
      )}
    </div>
  );
}

function shownMessage(row, shown) {
  return shown ? `${row.name} is in Explore.` : `${row.name} left Explore.`;
}

// That login's own programs, or its routines, each with its box.
function Shelf({ things, rows, detail, busy, onShow }) {
  const shownCount = rows.filter((r) => r.shown).length;
  return (
    <section
      aria-label={`${capitalize(things)} in Explore`}
      style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}
    >
      <h3 style={{ margin: 0, fontSize: 'var(--text-base)' }}>{capitalize(things)}</h3>
      <p style={{ margin: 0, fontSize: 14, color: 'var(--color-muted)' }}>
        {rows.length === 0
          ? `That login has no ${things} yet. Build some in the app while signed in as it.`
          : `${shownCount} of ${rows.length} shown in Explore. Showing one turns its link on.`}
      </p>
      {rows.map((row) => (
        <label
          key={row.id}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-3)',
            minHeight: 44,
            padding: '0 var(--space-3)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
            background: 'var(--color-surface)',
          }}
        >
          <input type="checkbox" checked={row.shown} disabled={busy} onChange={(e) => onShow(row, e.target.checked)} />
          <span style={{ flex: 1 }}>{row.name}</span>
          <span style={{ fontSize: 13, color: 'var(--color-muted)' }}>
            {detail(row)}
            {row.shared ? ' · link on' : ''}
          </span>
        </label>
      ))}
    </section>
  );
}

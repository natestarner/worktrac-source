import { useCallback, useEffect, useState } from 'react';
import SectionLabel from '../shared/SectionLabel';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useTags } from '../../hooks/useTags';
import { setMemberVisibility, setMuscleMap, updateDefaultUnit } from '../../api/account';
import { accountVocab, capitalize } from '../../utils/accountVocab';
import { setRestTimerPreference, setStepperIncrements } from '../../api/people';
import { createTag, deleteTag } from '../../api/tags';
import { downloadAllPeopleZip } from '../../api/export';
import { getHistory, getHistoryWindow } from '../../api/sessions';
import { queryKeys } from '../../api/queryKeys';
import { listImports, undoImport } from '../../api/dataImport';
import { formatDateLabel, toLocalDateStr } from '../../utils/datetime';
import { useOfflinePin } from '../../hooks/useOfflinePin';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { DEFAULT_DURATION_INCREMENT_SECONDS, DEFAULT_WEIGHT_INCREMENT } from '../../hooks/useStepperIncrements';
import { pinOffline, unpinOffline } from '../../lib/offlineMode';
import { flattenHistory } from '../../lib/historySync';
import Button from '../shared/Button';
import Spinner from '../shared/Spinner';
import Skeleton from '../shared/Skeleton';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import ImportDataModal from './ImportDataModal';
import PlusUpsell from '../shared/PlusUpsell';
import LegalLinks, { FamilySafetyLink } from '../shared/LegalLinks';
import { APP_BUILD } from '../../lib/appBuild';
import { invalidateAfterImport } from '../../lib/queryClient';
import Card from '../shared/Card';
import { planIncludes } from '../../utils/planFeatures';
import BackLink from '../shared/BackLink';
import { useGoBack } from '../../hooks/useGoBack';

// Every setting here is household-wide -- nothing is scoped to whichever person happens to be
// active. Units and the shared tag vocabulary are account-level; the rest timer is a per-person
// preference but shown for EVERY person at once so the whole household is configured from one
// screen (not one toggle that depends on who's selected).
export default function AppSettingsTab() {
  const goBack = useGoBack();
  const { account, people, refreshPeople } = useAuth();
  // The derived entitlement, carried in the auth snapshot -- so this reads correctly on a cold
  // offline boot rather than depending on a request that may not have come back. An UNKNOWN plan
  // (a snapshot written before billing shipped, or one written by a NEWER build naming a tier this
  // bundle has never heard of) is treated as entitled on purpose: showing the real control and
  // letting the server answer is far better than telling a paying household its own import is
  // unavailable. That polarity lives in planIncludes now rather than in this file.
  const plan = account?.plan;
  const canImport = planIncludes(plan, 'DATA_IMPORT');
  // canWritePerson filters the per-person rows below: a member sees only their own, a trusted
  // member (MANAGER) everyone but the owner -- whose settings PersonService refuses them.
  const { isMember, isOwner, canWritePerson } = useAccountAccess();
  const vocab = accountVocab(account?.vocab);
  const unit = account?.defaultUnit || 'lb';
  const { openConfirm } = useUI();
  const offlinePinned = useOfflinePin();
  // Settings writes are Tier-3. They had the online gate but no error path -- a failed unit change
  // or tag delete left the old value on screen with no indication anything went wrong.
  const { online, run } = useGatedMutation();

  const { tags, loading: tagsLoading, refetch: refetchTags } = useTags();

  const [newTagName, setNewTagName] = useState('');
  const [tagNameError, setTagNameError] = useState(false);
  const [pendingUnit, setPendingUnit] = useState(null);
  const [pendingVisibility, setPendingVisibility] = useState(null);
  const [pendingMuscleMap, setPendingMuscleMap] = useState(null);
  const [pendingRestPerson, setPendingRestPerson] = useState(null);
  const [pendingStepperPerson, setPendingStepperPerson] = useState(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [imports, setImports] = useState([]);

  const queryClient = useQueryClient();

  // Whether "Export all data" has anything to download, across the whole household -- reuses the
  // exact keys/fetchers History and its window notice already read (queryKeys.history /
  // .historyWindow), so a household within offlineCacheWarm's MAX_WARMED_PEOPLE cap usually finds
  // this already cached rather than firing a new request. Empty when isMember since the Data
  // section never renders for a member (below).
  //
  // hiddenSessions > 0 covers a Free household whose only sessions are past the history window --
  // getHistory comes back empty, but the export is full-history and unclamped, so there IS
  // something to download. Same reasoning as HistoryTab's own Export data button.
  const historyQueries = useQueries({
    queries: (isMember ? [] : people).map((person) => ({
      queryKey: queryKeys.history(person.id),
      queryFn: () => getHistory(person.id, { readCached: () => queryClient.getQueryData(queryKeys.history(person.id)) }),
      select: flattenHistory,
    })),
  });
  const historyWindowQueries = useQueries({
    queries: (isMember ? [] : people).map((person) => ({
      queryKey: queryKeys.historyWindow(person.id),
      queryFn: () => getHistoryWindow(person.id),
    })),
  });
  const anyoneHasLoggedData =
    historyQueries.some((q) => (q.data?.length ?? 0) > 0) ||
    historyWindowQueries.some((q) => (q.data?.hiddenSessions ?? 0) > 0);

  // One request per person rather than one for the account, because listing imports is
  // person-scoped on the server and that is the property worth keeping -- an import belongs to
  // exactly one person. Household size is a handful, so the fan-out is cheap, and showing every
  // person at once matches how the rest-timer toggles already work on this screen.
  const refreshImports = useCallback(async () => {
    const results = await Promise.all(
      people.map(async (person) => {
        try {
          const batches = await listImports(person.id);
          return batches.map((batch) => ({ ...batch, personId: person.id, personName: person.name }));
        } catch {
          // A settings screen that can't reach the server still has every other setting to show,
          // so this degrades to "nothing to undo here" rather than to a broken page.
          return [];
        }
      }),
    );
    setImports(results.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  }, [people]);

  useEffect(() => {
    refreshImports();
  }, [refreshImports]);

  const guardedUndoImport = run(
    async (batch) => {
      await undoImport(batch.personId, batch.id);
      invalidateAfterImport(queryClient, batch.personId);
      await refreshImports();
    },
    {
      offlineMessage: 'You need a connection to undo an import.',
      errorMessage: "Couldn't undo that import.",
    },
  );

  // Says what it removes AND what it leaves, rather than letting "undo" imply more than it means.
  function confirmUndoImport(batch) {
    const sets = `${batch.setCount} ${batch.setCount === 1 ? 'set' : 'sets'}`;
    const workouts = `${batch.sessionCount} ${batch.sessionCount === 1 ? 'workout' : 'workouts'}`;
    openConfirm(
      `This removes the ${sets} and ${workouts} it added to ${batch.personName}'s history. `
        + 'Exercises, tags and notes it created stay.',
      () => guardedUndoImport(batch),
      { title: 'Undo this import?', confirmLabel: 'Undo import' },
    );
  }

  async function handleRestTimerToggle(personId, value) {
    setPendingRestPerson(personId);
    try {
      await setRestTimerPreference(personId, value);
      await refreshPeople();
    } finally {
      setPendingRestPerson(null);
    }
  }

  // Both increments go in one write because the endpoint takes both: the unchanged one is sent
  // back as-is rather than being left out, so a partial payload can never half-apply the pair.
  async function handleStepperIncrements(personId, weightIncrement, durationIncrementSeconds) {
    setPendingStepperPerson(personId);
    try {
      await setStepperIncrements(personId, weightIncrement, durationIncrementSeconds);
      await refreshPeople();
    } finally {
      setPendingStepperPerson(null);
    }
  }

  async function handleUnitSelect(unit) {
    if (unit === account.defaultUnit || pendingUnit) return;
    setPendingUnit(unit);
    try {
      await updateDefaultUnit(unit);
      await refreshPeople();
    } finally {
      setPendingUnit(null);
    }
  }

  async function handleAddTag(name) {
    const trimmed = (name ?? newTagName).trim();
    if (!trimmed) {
      setTagNameError(true);
      return;
    }
    await createTag(trimmed);
    setNewTagName('');
    await refetchTags();
  }

  async function handleDeleteTag(tag) {
    await deleteTag(tag.id);
    await refetchTags();
  }

  // The `label` argument is only for the pending spinner -- keyed by label rather than by value so
  // `false` doesn't read as "nothing pending", which is exactly the bug a boolean key invites here.
  async function handleVisibilitySelect(value, label) {
    if (account?.membersSeeEveryone === value || pendingVisibility) return;
    setPendingVisibility(label);
    try {
      await setMemberVisibility(value);
      await refreshPeople();
    } finally {
      setPendingVisibility(null);
    }
  }

  // Keyed by label for the spinner, like handleVisibilitySelect: `false` must not read as "nothing
  // pending". Absent on the account (a snapshot from before the setting) reads as off, its default.
  async function handleMuscleMapSelect(value, label) {
    if ((account?.muscleMapEnabled === true) === value || pendingMuscleMap) return;
    setPendingMuscleMap(label);
    try {
      await setMuscleMap(value);
      await refreshPeople();
    } finally {
      setPendingMuscleMap(null);
    }
  }

  const guardedUnitSelect = run(handleUnitSelect, { offlineMessage: 'Changing units needs a connection.' });
  // showServerMessage so the 409 explains itself. This control is hidden on a tier without
  // PRIVATE_MEMBERS, so the refusal should be unreachable -- but a stale auth snapshot naming a
  // tier this bundle predates can still get here, and "check your connection" would send somebody
  // hunting for signal over something no connection fixes.
  const guardedVisibilitySelect = run(handleVisibilitySelect, {
    offlineMessage: 'Changing this needs a connection.',
    errorMessage: "Couldn't change that setting.",
    showServerMessage: true,
  });
  const guardedMuscleMapSelect = run(handleMuscleMapSelect, {
    offlineMessage: 'Changing this needs a connection.',
    errorMessage: "Couldn't change that setting.",
  });
  const guardedRestTimerToggle = run(handleRestTimerToggle, { offlineMessage: 'Changing this needs a connection.' });
  const guardedStepperIncrements = run(handleStepperIncrements, { offlineMessage: 'Changing this needs a connection.' });
  const guardedAddTag = run(handleAddTag, { offlineMessage: 'Adding a tag needs a connection.' });
  const guardedDeleteTag = run(handleDeleteTag, { offlineMessage: 'Deleting a tag needs a connection.' });

  return (
    <div>
      <BackLink onClick={goBack}>&larr; Back</BackLink>

      <SectionLabel>Units</SectionLabel>
      <Card size="dense" style={{ marginBottom: 24 }}>
        <div style={{ fontSize: 14, color: 'var(--color-muted)', marginBottom: 12 }}>
          Default unit for new sets entered from now on. Sets already logged keep the unit they were recorded in. Changing this never rewrites past numbers.
        </div>
        {/* MANAGE_HOUSEHOLD, so owner-only. A member gets the VALUE rather than a greyed-out
            toggle: the unit is genuinely useful information to them (it is what their own new sets
            will be recorded in), while a dead switch communicates only that something is broken.
            Naming who can change it answers the obvious next question in the same breath. */}
        {!isOwner ? (
          <div style={{ fontSize: 15, fontWeight: 600 }}>
            {account?.defaultUnit}
            <span style={{ display: 'block', fontSize: 13, fontWeight: 400, color: 'var(--color-muted)', marginTop: 4 }}>
              Set by the household owner.
            </span>
          </div>
        ) : (
        <div style={{ display: 'flex', gap: 'var(--space-1)', background: 'var(--color-subtle-bg)', borderRadius: 'var(--radius-md)', padding: 'var(--space-1)', maxWidth: 220 }}>
          {['lb', 'kg'].map((unit) => {
            const active = account?.defaultUnit === unit;
            const loading = pendingUnit === unit;
            const textColor = active ? 'var(--color-accent)' : 'var(--color-muted)';
            return (
              <button
                key={unit}
                onClick={() => guardedUnitSelect(unit)}
                disabled={!!pendingUnit || !online}
                title={online ? undefined : 'Changing units needs a connection.'}
                style={{
                  flex: 1,
                  minHeight: 40,
                  padding: 'var(--space-2) 0',
                  border: 'none',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: 'var(--text-sm)',
                  fontWeight: 'var(--weight-semibold)',
                  cursor: online ? 'pointer' : 'not-allowed',
                  background: active ? 'var(--color-surface)' : 'transparent',
                  color: textColor,
                  boxShadow: active ? 'var(--shadow-1)' : 'none',
                  opacity: online ? 1 : 0.5,
                  position: 'relative',
                }}
              >
                <span style={{ visibility: loading ? 'hidden' : undefined }}>{unit}</span>
                {loading && (
                  <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Spinner size={14} color={textColor} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
        )}
      </Card>

      {/* Only on a tier that sells it, and only for the OWNER.
          - planIncludes, never `plan === 'PRO'`: asking for a feature is what keeps this working
            when Team arrives with its own answer. See planFeatures.js.
          - isOwner, never `!isMember`: a MANAGER runs the roster but must not decide whether the
            clients can see each other. That promise belongs to whoever made it, and the server
            agrees -- MANAGE_HOUSEHOLD is owner-only.
          - Hidden rather than disabled for anyone else, matching the rule in member-access.md: a
            greyed control is for something you could do under other circumstances, and no member
            or manager ever can. */}
      {isOwner && planIncludes(account?.plan, 'PRIVATE_MEMBERS') && (
        <>
          <SectionLabel>{capitalize(vocab.member)} privacy</SectionLabel>
          <Card size="dense" style={{ marginBottom: 24 }}>
            <div style={{ fontSize: 14, color: 'var(--color-muted)', marginBottom: 12 }}>
              Private means each {vocab.member} sees only their own workouts. You and your{' '}
              {vocab.manager}s still see everyone. Shared lets everyone on the {vocab.account} see
              each other&rsquo;s progress.
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-1)', background: 'var(--color-subtle-bg)', borderRadius: 'var(--radius-md)', padding: 'var(--space-1)', maxWidth: 220 }}>
              {[
                { value: false, label: 'Private' },
                { value: true, label: 'Shared' },
              ].map(({ value, label }) => {
                const active = account?.membersSeeEveryone === value;
                const loading = pendingVisibility === label;
                const textColor = active ? 'var(--color-accent)' : 'var(--color-muted)';
                return (
                  <button
                    key={label}
                    onClick={() => guardedVisibilitySelect(value, label)}
                    disabled={!!pendingVisibility || !online}
                    title={online ? undefined : 'Changing this needs a connection.'}
                    aria-label={`${capitalize(vocab.member)} privacy ${label}`}
                    style={{
                      flex: 1,
                      minHeight: 40,
                      padding: 'var(--space-2) 0',
                      border: 'none',
                      borderRadius: 'var(--radius-sm)',
                      fontSize: 'var(--text-sm)',
                      fontWeight: 'var(--weight-semibold)',
                      cursor: online ? 'pointer' : 'not-allowed',
                      background: active ? 'var(--color-surface)' : 'transparent',
                      color: textColor,
                      boxShadow: active ? 'var(--shadow-1)' : 'none',
                      opacity: online ? 1 : 0.5,
                      position: 'relative',
                    }}
                  >
                    <span style={{ visibility: loading ? 'hidden' : undefined }}>{label}</span>
                    {loading && (
                      <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Spinner size={14} color={textColor} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </Card>
        </>
      )}

      {/* Account-wide and OFF by default (V102), decided with Nate 2026-11-08. The wording says why
          it starts off without calling the drawings mature: they are a gym's muscle chart, and the
          point is that each household chooses. MANAGE_HOUSEHOLD, so only the owner gets the
          switch; anyone else gets the value and who sets it, like Units. Every place that would
          draw a body reads this through hooks/useMuscleMap.js and links back here when it's off. */}
      <SectionLabel>Muscle highlighter</SectionLabel>
      <Card size="dense" style={{ marginBottom: 24 }}>
        <div style={{ fontSize: 14, color: 'var(--color-muted)', marginBottom: 12 }}>
          Shades the muscles each exercise works on a drawing of the human body, front and back: in
          About this exercise, in exercise previews and on Trends. It&rsquo;s off by default so each{' '}
          {vocab.account} can decide whether to show anatomy drawings, which some families with
          young children prefer to leave out. The muscle names are listed either way.
        </div>
        {!isOwner ? (
          <div style={{ fontSize: 15, fontWeight: 600 }}>
            {account?.muscleMapEnabled === true ? 'On' : 'Off'}
            <span style={{ display: 'block', fontSize: 13, fontWeight: 400, color: 'var(--color-muted)', marginTop: 4 }}>
              Set by the {vocab.owner}.
            </span>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 'var(--space-1)', background: 'var(--color-subtle-bg)', borderRadius: 'var(--radius-md)', padding: 'var(--space-1)', maxWidth: 220 }}>
            {[
              { value: false, label: 'Off' },
              { value: true, label: 'On' },
            ].map(({ value, label }) => {
              const active = (account?.muscleMapEnabled === true) === value;
              const loading = pendingMuscleMap === label;
              const textColor = active ? 'var(--color-accent-text)' : 'var(--color-muted)';
              return (
                <button
                  key={label}
                  onClick={() => guardedMuscleMapSelect(value, label)}
                  disabled={!!pendingMuscleMap || !online}
                  title={online ? undefined : 'Changing this needs a connection.'}
                  aria-label={`Muscle highlighter ${label}`}
                  aria-pressed={active}
                  style={{
                    flex: 1,
                    minHeight: 40,
                    padding: 'var(--space-2) 0',
                    border: 'none',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 'var(--text-sm)',
                    fontWeight: 'var(--weight-semibold)',
                    cursor: online ? 'pointer' : 'not-allowed',
                    background: active ? 'var(--color-surface)' : 'transparent',
                    color: textColor,
                    boxShadow: active ? 'var(--shadow-1)' : 'none',
                    opacity: online ? 1 : 0.5,
                    position: 'relative',
                  }}
                >
                  <span style={{ visibility: loading ? 'hidden' : undefined }}>{label}</span>
                  {loading && (
                    <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <Spinner size={14} color={textColor} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </Card>

      <SectionLabel>Offline Mode</SectionLabel>
      <Card size="dense" style={{ marginBottom: 24 }}>
        <div style={{ fontSize: 14, color: 'var(--color-muted)', marginBottom: 12 }}>
          Turn this on if you&rsquo;re somewhere with a bad connection. The app stops trying to reach
          the server. Everything you log is saved on this device and syncs automatically once
          you turn it back off.
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-1)', background: 'var(--color-subtle-bg)', borderRadius: 'var(--radius-md)', padding: 'var(--space-1)', maxWidth: 220 }}>
          {[
            { value: false, label: 'Off' },
            { value: true, label: 'On' },
          ].map(({ value, label }) => {
            const active = offlinePinned === value;
            return (
              <button
                key={label}
                onClick={() => (value ? pinOffline() : unpinOffline())}
                aria-label={`Offline mode ${label}`}
                style={{
                  flex: 1,
                  minHeight: 40,
                  padding: 'var(--space-2) 0',
                  border: 'none',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: 'var(--text-sm)',
                  fontWeight: 'var(--weight-semibold)',
                  cursor: 'pointer',
                  background: active ? 'var(--color-surface)' : 'transparent',
                  color: active ? 'var(--color-accent-text)' : 'var(--color-muted)',
                  boxShadow: active ? 'var(--shadow-1)' : 'none',
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      </Card>

      <SectionLabel>Rest Timer</SectionLabel>
      <Card size="dense" style={{ marginBottom: 24 }}>
        <div style={{ fontSize: 14, color: 'var(--color-muted)', marginBottom: 16 }}>
          After each set, show how long you have been resting, per person, counting up toward a
          90-second target. Rest between sets is always recorded for Trends either way.
        </div>
        {/* ⚠️ The ONE place a person list is filtered client-side. Everywhere else the server's
            PersonService.list is the only filter, deliberately, so no screen can forget one.
            This is not a visibility rule -- a member with visibility ON can already see these
            people everywhere else -- it is a display choice inside an already-visible set: a
            sibling's rest-timer preference is not information a member needs, and a column of
            greyed toggles for other people is noise that invites "why can't I change this?".
            Their own row stays fully interactive: the rest timer is a per-person training
            preference, and a member turning theirs off mid-workout must not need the owner. */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {people
            .filter((person) => canWritePerson(person.id))
            .map((person) => {
            const personEnabled = person.restTimerEnabled ?? true;
            const busy = pendingRestPerson === person.id;
            return (
              <div key={person.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ fontSize: 15, fontWeight: 600 }}>{person.name}</div>
                <div style={{ display: 'flex', gap: 'var(--space-1)', background: 'var(--color-subtle-bg)', borderRadius: 'var(--radius-md)', padding: 'var(--space-1)', width: 160 }}>
                  {[
                    { value: true, label: 'On' },
                    { value: false, label: 'Off' },
                  ].map(({ value, label }) => {
                    const active = personEnabled === value;
                    return (
                      <button
                        key={label}
                        onClick={() => guardedRestTimerToggle(person.id, value)}
                        disabled={busy || !online}
                        title={online ? undefined : 'Changing this needs a connection.'}
                        aria-label={`Rest timer ${label} for ${person.name}`}
                        style={{
                          flex: 1,
                          padding: '9px 0',
                          border: 'none',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: 'var(--text-sm)',
                          fontWeight: 'var(--weight-semibold)',
                          cursor: busy || !online ? 'default' : 'pointer',
                          background: active ? 'var(--color-surface)' : 'transparent',
                          color: active ? 'var(--color-accent-text)' : 'var(--color-muted)',
                          boxShadow: active ? 'var(--shadow-1)' : 'none',
                          opacity: online ? 1 : 0.5,
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <SectionLabel>Steppers</SectionLabel>
      <Card size="dense" style={{ marginBottom: 24 }}>
        <div style={{ fontSize: 14, color: 'var(--color-muted)', marginBottom: 16 }}>
          How far one tap of &minus; or + moves the weight and the time on the Log screen. Press and
          hold a button to run through the numbers quickly.
        </div>
        {/* Filtered exactly like the rest timer above, and for the same reason: how big a jump
            somebody else takes is not information a member needs, and a column of greyed controls
            for other people invites "why can't I change this?". Their own stays interactive. */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {people
            .filter((person) => canWritePerson(person.id))
            .map((person) => {
              const weight = Number(person.weightIncrement ?? DEFAULT_WEIGHT_INCREMENT);
              const seconds = Number(person.durationIncrementSeconds ?? DEFAULT_DURATION_INCREMENT_SECONDS);
              const busy = pendingStepperPerson === person.id;
              return (
                <div key={person.id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 15, fontWeight: 600 }}>{person.name}</div>
                  <IncrementPills
                    rowLabel={`Weight (${unit})`}
                    options={WEIGHT_INCREMENT_OPTIONS.map((value) => ({
                      value,
                      label: String(value),
                      // Every label on a screen must be mutually non-containing -- Playwright
                      // matches an accessible name as a case-insensitive SUBSTRING. The unit
                      // suffix is what keeps "step 1 lb" out of "step 10 lb".
                      ariaLabel: `Weight step ${value} ${unit} for ${person.name}`,
                    }))}
                    selected={weight}
                    onSelect={(value) => guardedStepperIncrements(person.id, value, seconds)}
                    disabled={busy || !online}
                    online={online}
                  />
                  <IncrementPills
                    rowLabel="Time"
                    options={DURATION_INCREMENT_OPTIONS.map((value) => ({
                      value,
                      label: `${value}s`,
                      ariaLabel: `Time step ${value}s for ${person.name}`,
                    }))}
                    selected={seconds}
                    onSelect={(value) => guardedStepperIncrements(person.id, weight, value)}
                    disabled={busy || !online}
                    online={online}
                  />
                </div>
              );
            })}
        </div>
      </Card>

      {/* In a Card like every other settings group. It was the one section drawn straight on the
          page, so its chips and field read as loose content between two cards rather than as a
          group of its own. */}
      <SectionLabel>Tags</SectionLabel>
      <Card size="dense" style={{ marginBottom: 24 }}>
        <div style={{ fontSize: 14, color: 'var(--color-muted)', marginBottom: 12 }}>
          Shared tags anyone on this account can apply to exercises from an exercise&rsquo;s Customize screen.
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', marginBottom: 'var(--space-4)' }}>
          {tagsLoading && [88, 64, 104, 72].map((w, i) => <Skeleton key={i} width={w} height={34} radius={999} />)}
          {!tagsLoading &&
            tags.map((t) => (
              <div key={t.id} style={categoryChipStyle}>
                {t.name}
                {/* An owner may always delete any tag. A member may delete only one they created
                    AND that nobody else has applied yet -- the same shape as the (unshipped-to-this-
                    screen) rename rule, and the server is the one deciding it: `t.deletable` is
                    TagDto's own answer to "would DELETE succeed for me right now", so this never
                    re-derives authorship or in-use from raw ids. Hidden rather than disabled -- see
                    ProfileTab for why a control the server would refuse is not greyed out instead. */}
                {(!isMember || t.deletable) && (
                <OfflineDisabledWrap message="Deleting a tag needs a connection.">
                  <button
                    onClick={() => openConfirm("It will be removed from every exercise it's applied to.", () => guardedDeleteTag(t), { title: `Delete tag "${t.name}"?` })}
                    style={{ background: 'none', border: 'none', color: 'var(--color-muted)', fontSize: 15, cursor: 'pointer' }}
                  >
                    &times;
                  </button>
                </OfflineDisabledWrap>
                )}
              </div>
            ))}
          {!tagsLoading && tags.length === 0 && (
            <div style={{ fontSize: 13, color: 'var(--color-muted)' }}>No tags yet.</div>
          )}
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          <input
            value={newTagName}
            onChange={(e) => {
              setNewTagName(e.target.value);
              if (tagNameError) setTagNameError(false);
            }}
            placeholder="New tag name"
            // 16px avoids iOS Safari's input-zoom -- see ExercisePicker.jsx's fontSize comment.
            style={{
              flex: 1,
              padding: '12px 14px',
              border: `1px solid ${tagNameError ? 'var(--color-danger)' : 'var(--color-border)'}`,
              borderRadius: 'var(--radius-md)',
              fontSize: 16,
            }}
          />
          <OfflineDisabledWrap message="Adding a tag needs a connection.">
            <Button variant="dark" onClick={() => guardedAddTag()}>
              Add
            </Button>
          </OfflineDisabledWrap>
        </div>
        {tagNameError && (
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-danger)', marginTop: 6 }}>Enter a tag name.</div>
        )}
      </Card>

      {/* The whole Data section is household-wide: the export is EVERY person's history in one
          file (EXPORT_ACCOUNT_DATA) and the import writes in bulk (IMPORT_DATA). Both are
          owner-only, and both 403 for a member, so the section is hidden rather than shown with
          two dead buttons.

          A member is NOT locked out of their own data -- per-person export lives on History and
          follows VIEW, so they can still take their own workouts out. Keeping the two apart is
          the point: "members can see everyone" must not quietly become "any member can walk out
          with the household's complete history in one click". */}
      {isOwner && (
      <>
      <SectionLabel>Data</SectionLabel>
      <Card size="dense" style={{ marginBottom: 24 }}>
        <div style={{ fontSize: 14, color: 'var(--color-muted)', marginBottom: 12 }}>
          Download a CSV of every set ever logged, for every person on this account. One file per person, zipped together.
        </div>
        <OfflineDisabledWrap message="Exporting needs a connection.">
          <Button
            onClick={downloadAllPeopleZip}
            disabled={!anyoneHasLoggedData}
            title={anyoneHasLoggedData ? undefined : 'Nothing to export yet.'}
            fullWidth
          >
            Export all data
          </Button>
        </OfflineDisabledWrap>

        <div style={{ fontSize: 14, color: 'var(--color-muted)', margin: '18px 0 12px' }}>
          Bring workouts in from a CSV or Excel file: one this app exported, or a spreadsheet of your
          own. You choose who it belongs to, and see exactly what will be added before anything is saved.
        </div>
        {/* Importing is a Plus feature, so a Free household gets the explanation INSTEAD of a
            button that would 403. Exporting above is deliberately not gated on either plan --
            every household can always take its own data out. */}
        {canImport ? (
          <OfflineDisabledWrap message="Importing needs a connection.">
            <Button onClick={() => setShowImportModal(true)} fullWidth>
              Import data
            </Button>
          </OfflineDisabledWrap>
        ) : (
          <PlusUpsell plan={plan}>Importing past workouts is part of Plus.</PlusUpsell>
        )}

        {imports.length > 0 && (
          <div style={{ marginTop: 20, borderTop: '1px solid var(--color-border)', paddingTop: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-muted)', marginBottom: 10 }}>
              Recent imports
            </div>
            {imports.map((batch) => (
              <div key={batch.id} style={importRowStyle}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--color-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {batch.filename || 'Imported file'}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--color-muted)' }}>
                    {batch.personName} &middot; {formatDateLabel(toLocalDateStr(batch.createdAt))} &middot;{' '}
                    {batch.setCount} {batch.setCount === 1 ? 'set' : 'sets'}
                    {batch.undoneAt ? ' \u00b7 undone' : ''}
                  </div>
                </div>
                {!batch.undoneAt && (
                  <OfflineDisabledWrap message="Undoing an import needs a connection.">
                    <Button onClick={() => confirmUndoImport(batch)} variant="ghost" size="sm">
                      Undo
                    </Button>
                  </OfflineDisabledWrap>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
      </>
      )}

      {showImportModal && (
        <ImportDataModal
          onClose={() => {
            setShowImportModal(false);
            refreshImports();
          }}
        />
      )}

      <SectionLabel>Legal</SectionLabel>
      <div style={{ fontSize: 14, color: 'var(--color-muted)', marginBottom: 24 }}>
        <LegalLinks />
        {/* A household's page, so only on a family account: a trainer's clients are not their
            kids. Keyed on the server-derived noun (accountVocab), whose fallback is the family
            one, so a snapshot from before vocab existed still shows it. */}
        {vocab.account === 'household' && (
          <div style={{ marginTop: 6 }}>
            <FamilySafetyLink>How we keep kids safe</FamilySafetyLink>
          </div>
        )}
      </div>

      {/* The build stamp existed already, but the only place anyone could read it was inside Contact
          Us's "What gets sent" disclosure -- i.e. you had to be filing a bug report, and had to
          expand a panel, to find out which version you were on. It is the first thing any support
          conversation needs, so it belongs somewhere you can just go and look. */}
      <SectionLabel>About</SectionLabel>
      <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-muted)', marginBottom: 'var(--space-6)' }}>
        <div>Huddle · build {APP_BUILD}</div>
        {/* The app's one trademark claim, kept here rather than as a ™ on the sign-in lockup or
            the header: the notice does the legal work, and the brand stays clean where people look
            at it. Same sentence as the marketing footer (marketing.md); ™ becomes ® everywhere
            together once the registration issues. */}
        <div style={{ fontSize: 'var(--text-xs)', marginTop: 'var(--space-1)' }}>
          Huddle™ and the Huddle logo are trademarks of Starner Consulting Co.
        </div>
      </div>
    </div>
  );
}

// Two of these render per person, so the pill row is a component rather than a fourth copy of the
// segmented-pill markup in this file. Same visual recipe as the unit / visibility / rest-timer
// groups above it -- deliberately not SegmentedToggle, which none of them use, because these carry
// a per-person aria-label and a disabled/offline state that primitive has no term for.
function IncrementPills({ rowLabel, options, selected, onSelect, disabled, online }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <div style={{ fontSize: 14, color: 'var(--color-muted)', flexShrink: 0 }}>{rowLabel}</div>
      <div
        style={{
          display: 'flex',
          gap: 'var(--space-1)',
          background: 'var(--color-subtle-bg)',
          borderRadius: 'var(--radius-md)',
          padding: 'var(--space-1)',
        }}
      >
        {options.map(({ value, label, ariaLabel }) => {
          const active = selected === value;
          return (
            <button
              key={label}
              onClick={() => onSelect(value)}
              disabled={disabled}
              title={online ? undefined : 'Changing this needs a connection.'}
              aria-label={ariaLabel}
              style={{
                minWidth: 40,
                padding: '9px 10px',
                border: 'none',
                borderRadius: 'var(--radius-sm)',
                fontSize: 'var(--text-sm)',
                fontWeight: 'var(--weight-semibold)',
                cursor: disabled ? 'default' : 'pointer',
                background: active ? 'var(--color-surface)' : 'transparent',
                color: active ? 'var(--color-accent-text)' : 'var(--color-muted)',
                boxShadow: active ? 'var(--shadow-1)' : 'none',
                opacity: online ? 1 : 0.5,
              }}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 1 is the smallest useful nudge (a fixed-weight dumbbell rack, or a machine's pin), 2.5 is a
// standard plate pair and the default, 10 is a plate a side. In whichever unit the account works
// in: a step size is not a weight, so these are not converted between lb and kg.
const WEIGHT_INCREMENT_OPTIONS = [1, 2.5, 5, 10];
// 1s for someone chasing a personal best by a second; 30s for long carries.
const DURATION_INCREMENT_OPTIONS = [1, 5, 10, 15, 30];

const importRowStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  padding: '8px 0',
};

const categoryChipStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 8px 8px 14px',
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: 999,
  fontSize: 14,
  fontWeight: 'var(--weight-semibold)',
};

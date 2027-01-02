import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import SectionLabel from '../shared/SectionLabel';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useTags } from '../../hooks/useTags';
import { refreshRoutineLists } from '../../hooks/useRoutines';
import { setMemberVisibility, setMuscleMap, updateDefaultUnit } from '../../api/account';
import { accountVocab, capitalize } from '../../utils/accountVocab';
import { getSubscription } from '../../api/billing';
import { listBodyWeights, setBodyWeightTracking } from '../../api/bodyWeights';
import { setRestTimerPreference, setStepperIncrements, setSuggestWeights } from '../../api/people';
import { createTag, deleteTag } from '../../api/tags';
import { downloadAllPeopleZip } from '../../api/export';
import { getHistory, getHistoryWindow } from '../../api/sessions';
import { queryKeys } from '../../api/queryKeys';
import { listImports, undoImport } from '../../api/dataImport';
import { formatDateLabel, toLocalDateStr } from '../../utils/datetime';
import { useOfflinePin } from '../../hooks/useOfflinePin';
import { householdPairs } from '../../utils/plates';
import { CLIENTS_SEE_TAGS } from '../../utils/tagWords';
import HouseholdPlates from './HouseholdPlates';
import { useAppState } from '../../context/AppStateContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { usePrograms } from '../../hooks/usePrograms';
import { DEFAULT_DURATION_INCREMENT_SECONDS, DEFAULT_WEIGHT_INCREMENT } from '../../hooks/useStepperIncrements';
import { pinOffline, unpinOffline } from '../../lib/offlineMode';
import { flattenHistory } from '../../lib/historySync';
import Button from '../shared/Button';
import Facts from '../shared/Facts';
import SegmentedToggle from '../shared/SegmentedToggle';
import Switch from '../shared/Switch';
import { IconChevronRight } from '../shared/icons';
import Skeleton from '../shared/Skeleton';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import ImportDataModal from './ImportDataModal';
import AiConnectionsSection from './AiConnectionsSection';
import SiriSection from './SiriSection';
import TrainerMessagesSection from './TrainerMessagesSection';
import HealthSection, { healthValue, useHealthAccess } from './HealthSection';
import { useVoiceStartAppName } from '../../hooks/useVoiceStartAppName';
import { useHealthSaving } from '../../hooks/useHealthSaving';
import { useTrainerMessages } from '../../hooks/useTrainerMessages';
import PlusLock from '../shared/PlusLock';
import LegalLinks, { FamilySafetyLink } from '../shared/LegalLinks';
import RestAlertLog from './RestAlertLog';
import SpokenSwitch from '../timed/SpokenSwitch';
import { canSpeak, isNativeApp } from '../../lib/native';
import { useSpeaksSteps } from '../../lib/spokenSteps';
import { APP_BUILD } from '../../lib/appBuild';
import { invalidateAfterImport } from '../../lib/queryClient';
import Card from '../shared/Card';
import { planIncludes } from '../../utils/planFeatures';
import PageTopbar from '../shared/PageTopbar';
import { useGoBack } from '../../hooks/useGoBack';

// Every setting here is household-wide -- nothing is scoped to whichever person happens to be
// active. Units and the shared tag vocabulary are account-level; the rest timer is a per-person
// preference but shown for EVERY person at once so the whole household is configured from one
// screen (not one toggle that depends on who's selected).
// Who a per-person switch is on for, in words: "3 of 3 on" read as a count of something.
function onFor(count, people) {
  if (!count) return 'Off';
  if (people === 1) return 'On';
  return count === people ? 'On for everyone' : `On for ${count} of ${people}`;
}

export default function AppSettingsTab() {
  const goBack = useGoBack();
  const { section: sectionId } = useParams();
  const { account, people, refreshPeople, client } = useAuth();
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
  const { isMember, isOwner, isPrivateClient, hasPrivateClients, canWritePerson, selfPersonId } = useAccountAccess();
  // Anyone a trainer can remind: not the owner, and only a login that is a person, on a plan with it.
  const hearsFromTrainer = !isOwner && selfPersonId != null && planIncludes(plan, 'CLIENT_REMINDERS');
  const { data: trainerMessages } = useTrainerMessages(hearsFromTrainer);
  const [healthAccess, setHealthAccess] = useHealthAccess();
  const { saving: healthSaving } = useHealthSaving();
  const siriAppName = useVoiceStartAppName();
  const speaksSteps = useSpeaksSteps();
  const vocab = accountVocab(account?.vocab);
  const unit = account?.defaultUnit || 'lb';
  const { openConfirm, showToast } = useUI();
  const { activePersonId } = useAppState();
  const { programs } = usePrograms(activePersonId);
  const offlinePinned = useOfflinePin();
  // Settings writes are Tier-3. They had the online gate but no error path -- a failed unit change
  // or tag delete left the old value on screen with no indication anything went wrong.
  const { online, run } = useGatedMutation();

  // How many clients, for the question on Client privacy. The server's own count (it knows an assistant
  // from a client; the people list here doesn't). Without it the question just leaves the number out.
  const { data: subscription } = useQuery({
    queryKey: queryKeys.subscription(),
    queryFn: getSubscription,
    enabled: sectionId === 'privacy' && isOwner && planIncludes(plan, 'PRIVATE_MEMBERS'),
  });

  const { tags, loading: tagsLoading, refetch: refetchTags } = useTags();

  const [newTagName, setNewTagName] = useState('');
  const [tagNameError, setTagNameError] = useState(false);
  const [pendingUnit, setPendingUnit] = useState(null);
  const [pendingVisibility, setPendingVisibility] = useState(null);
  const [pendingMuscleMap, setPendingMuscleMap] = useState(null);
  const [pendingRestPerson, setPendingRestPerson] = useState(null);
  const [pendingSuggestPerson, setPendingSuggestPerson] = useState(null);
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
  const bodyWeightQueries = useQueries({
    queries: (isMember ? [] : people.filter((person) => person.bodyWeightOn)).map((person) => ({
      queryKey: queryKeys.bodyWeights(person.id),
      queryFn: () => listBodyWeights(person.id),
    })),
  });
  const anyoneHasLoggedData =
    bodyWeightQueries.some((q) => (q.data?.length ?? 0) > 0) ||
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
    const sets = `the ${batch.setCount.toLocaleString('en-US')} ${batch.setCount === 1 ? 'set' : 'sets'}`;
    // None for a file that only added to workouts already there.
    const workouts = batch.sessionCount === 0 ? '' : ` and ${batch.sessionCount.toLocaleString('en-US')} ${batch.sessionCount === 1 ? 'workout' : 'workouts'}`;
    openConfirm(
      `This removes ${sets}${workouts} it added to ${batch.personName}'s history. `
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

  async function handleSuggestWeights(personId, value) {
    setPendingSuggestPerson(personId);
    try {
      await setSuggestWeights(personId, value);
      await refreshPeople();
    } finally {
      setPendingSuggestPerson(null);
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
    refreshRoutineLists(queryClient); // it came off every routine that had it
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

  // Sharing asks first, once, and says how many: one tap showed every client to the others (Nate,
  // 2026-12-26). Going back to Private asks only while a program is shared: that takes it off everybody's screen
  // (Nate, 2027-01-01).
  function askVisibility(value) {
    const change = () => guardedVisibilitySelect(value, PRIVACY_OPTIONS.find((o) => o.value === value).label);
    const sharing = new Set(programs.filter((p) => p.family).flatMap((p) => p.people)).size;
    if (!value && account?.membersSeeEveryone && sharing > 0) {
      openConfirm(`${sharing === 1 ? '1 person is' : `${sharing} people are`} doing a ${vocab.group} program. It’s hidden while this is Private.`, change, {
        title: 'Change to Private?',
        confirmLabel: 'Change to Private',
        destructive: false,
      });
      return;
    }
    if (!value || account?.membersSeeEveryone === value) {
      change();
      return;
    }
    const count = subscription?.clientCount;
    const who = count > 2 ? `all ${count} ${vocab.member}s` : count === 2 ? `both ${vocab.member}s` : `${vocab.member}s`;
    openConfirm(
      `Each ${vocab.member} will see everyone’s name, workouts, records and check-ins, yours included. `
        + 'Turning it back to Private hides them again.',
      change,
      { title: `Let ${who} see each other’s workouts?`, confirmLabel: 'Share', destructive: false },
    );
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
  const guardedBodyWeight = run(
    async (person, enabled) => {
      await setBodyWeightTracking(person.id, enabled);
      queryClient.removeQueries({ queryKey: queryKeys.bodyWeights(person.id) });
      await refreshPeople();
      if (enabled) showToast('Body weight is in the account menu');
    },
    { offlineMessage: 'Changing this needs a connection.' },
  );
  // Turning it on says they are an adult, so it is asked, never assumed from a tap on a switch.
  function askBodyWeight(person, enabled) {
    if (enabled) {
      openConfirm(`Body weight is for adults. Turn it on only if ${person.name} is 18 or older.`, () => guardedBodyWeight(person, true), {
        title: `Is ${person.name} 18 or older?`,
        confirmLabel: 'Yes, turn on',
        destructive: false,
      });
    } else {
      openConfirm(`This deletes every weight saved for ${person.name}. It can’t be undone.`, () => guardedBodyWeight(person, false), {
        title: `Turn off body weight for ${person.name}?`,
        confirmLabel: 'Turn off',
      });
    }
  }
  const guardedSuggestWeights = run(handleSuggestWeights, { offlineMessage: 'Changing this needs a connection.' });
  const guardedStepperIncrements = run(handleStepperIncrements, { offlineMessage: 'Changing this needs a connection.' });
  const guardedAddTag = run(handleAddTag, { offlineMessage: 'Adding a tag needs a connection.' });
  const guardedDeleteTag = run(handleDeleteTag, { offlineMessage: 'Deleting a tag needs a connection.' });

  // ── App settings as a list, a page per setting (Duet loop 5, N14) ──────────────────────────
  // /app/settings lists every setting with its current value; /app/settings/<id> is that setting's
  // own page with the control and its full explanation. Every control, handler and gate below is
  // the one this screen always had, moved, not rewritten: offline and owner-only behave as before.
  // The ids are addresses (Help and other screens may link to one), so don't rename them.
  const writablePeople = people.filter((person) => canWritePerson(person.id));
  const restOn = writablePeople.filter((person) => person.restTimerEnabled ?? true).length;
  // A client's list is the tags on their own things (TagService.list), so they add one there, not here: a tag
  // that is on nothing yet may not be listed.
  let tagsIntro = 'Shared tags anyone on this account can apply to exercises, from an exercise\u2019s Customize screen, and to routines, from a routine\u2019s Edit screen.';
  if (isPrivateClient) {
    tagsIntro = 'The tags on your exercises and routines. Add one from an exercise\u2019s Customize screen or a routine\u2019s Edit screen.';
  } else if (hasPrivateClients) {
    tagsIntro = `Put these on an exercise from its Customize screen, or on a routine from its Edit screen. ${CLIENTS_SEE_TAGS}`;
  }
  const trainersCall = isMember && planIncludes(account?.plan, 'ROSTER');
  const bodyWeightPeople = writablePeople.filter((person) => person.bodyWeightOn || !isMember);
  const bodyWeightCount = bodyWeightPeople.filter((person) => person.bodyWeightOn).length;
  const suggestOn = writablePeople.filter((person) => person.suggestWeights).length;
  const muscleMapOn = account?.muscleMapEnabled === true;
  const platesValue = householdPairs(account, account?.defaultUnit ?? unit) ? 'What we own' : 'Full gym set';
  const setByOwner = `Set by the ${vocab.owner}`;
  const ownerValue = (body) => (
    <div style={{ fontSize: 15, fontWeight: 600 }}>
      {body}
      <span style={{ display: 'block', fontSize: 13, fontWeight: 400, color: 'var(--color-muted)', marginTop: 4 }}>
        {setByOwner}.
      </span>
    </div>
  );

  const sections = [
    {
      id: 'units',
      title: 'Units',
      value: account?.defaultUnit ?? unit,
      ownerOnly: !isOwner,
      body: (
        <Card size="dense">
          <div style={explainStyle}>
            Default unit for new sets entered from now on. Sets already logged keep the unit they were recorded in. Changing this never rewrites past numbers.
          </div>
          {/* MANAGE_HOUSEHOLD, so owner-only. A member gets the VALUE rather than a greyed-out
              toggle: the unit is genuinely useful information to them (it is what their own new
              sets will be recorded in), while a dead switch communicates only that something is
              broken. Naming who can change it answers the obvious next question in the same breath. */}
          {!isOwner ? (
            ownerValue(account?.defaultUnit)
          ) : (
            <SegmentedToggle
              ariaLabel="Default unit"
              fill
              style={{ maxWidth: 220 }}
              options={[
                { value: 'lb', label: 'lb' },
                { value: 'kg', label: 'kg' },
              ]}
              value={account?.defaultUnit}
              onChange={(next) => guardedUnitSelect(next)}
              disabled={!!pendingUnit || !online}
              title={online ? undefined : 'Changing units needs a connection.'}
              pendingValue={pendingUnit}
            />
          )}
        </Card>
      ),
    },
    // Only on a tier that sells it, and only for the OWNER.
    // - planIncludes, never `plan === 'PRO'`: asking for a feature is what keeps this working when
    //   Team arrives with its own answer. See planFeatures.js.
    // - isOwner, never `!isMember`: a MANAGER runs the roster but must not decide whether the
    //   clients can see each other. That promise belongs to whoever made it, and the server agrees
    //   -- MANAGE_HOUSEHOLD is owner-only.
    // - Hidden rather than disabled for anyone else, matching the rule in member-access.md: a
    //   greyed control is for something you could do under other circumstances, and no member or
    //   manager ever can.
    isOwner && planIncludes(account?.plan, 'PRIVATE_MEMBERS') && {
      id: 'privacy',
      title: `${capitalize(vocab.member)} privacy`,
      value: account?.membersSeeEveryone ? 'Shared' : 'Private',
      body: (
        <Card size="dense">
          <div style={explainStyle}>
            Private means each {vocab.member} sees only their own workouts. You and your{' '}
            {vocab.manager}s still see everyone. Shared lets everyone on the {vocab.account} see
            each other&rsquo;s progress.
          </div>
          <SegmentedToggle
            ariaLabel={`${capitalize(vocab.member)} privacy`}
            fill
            style={{ maxWidth: 220 }}
            options={PRIVACY_OPTIONS.map(({ value, label }) => ({
              value,
              label,
              ariaLabel: `${capitalize(vocab.member)} privacy ${label}`,
            }))}
            value={account?.membersSeeEveryone}
            onChange={askVisibility}
            disabled={!!pendingVisibility || !online}
            title={online ? undefined : 'Changing this needs a connection.'}
            pendingValue={PRIVACY_OPTIONS.find((o) => o.label === pendingVisibility)?.value}
          />
        </Card>
      ),
    },
    // Account-wide and OFF by default (V102), decided with Nate 2026-11-08. The wording says why it
    // starts off without calling the drawings mature: they are a gym's muscle chart, and the point
    // is that each household chooses. MANAGE_HOUSEHOLD, so only the owner gets the switch; anyone
    // else gets the value and who sets it, like Units. Every place that would draw a body reads
    // this through hooks/useMuscleMap.js and links back here (/app/settings/muscles) when it's off.
    {
      id: 'muscles',
      title: 'Muscle highlighter',
      value: muscleMapOn ? 'On' : 'Off',
      ownerOnly: !isOwner,
      body: (
        <Card size="dense">
          {isOwner && (
            <SwitchRow label="Muscle highlighter">
              <Switch
                label="Muscle highlighter"
                checked={muscleMapOn}
                onChange={(value) => guardedMuscleMapSelect(value, value ? 'On' : 'Off')}
                disabled={!!pendingMuscleMap || !online}
                pending={!!pendingMuscleMap}
                title={online ? undefined : 'Changing this needs a connection.'}
              />
            </SwitchRow>
          )}
          <div style={explainStyle}>
            Shades the muscles each exercise works on a drawing of the human body, front and back: when
            you tap its muscles on Log, in exercise previews and on Trends. It&rsquo;s off by default so each{' '}
            {vocab.account} can decide whether to show anatomy drawings, which some people prefer to
            leave out. The muscle names are listed either way.
          </div>
          {!isOwner && ownerValue(muscleMapOn ? 'On' : 'Off')}
        </Card>
      ),
    },
    {
      id: 'offline',
      title: 'Offline mode',
      value: offlinePinned ? 'On' : 'Off',
      body: (
        <Card size="dense">
          <SwitchRow label="Offline mode">
            <Switch label="Offline mode" checked={offlinePinned} onChange={(value) => (value ? pinOffline() : unpinOffline())} />
          </SwitchRow>
          <div style={explainStyle}>
            Turn this on if you&rsquo;re somewhere with a bad connection. The app stops trying to reach
            the server. Everything you log is saved on this device and syncs automatically once
            you turn it back off.
          </div>
        </Card>
      ),
    },
    // The app on an iPhone or iPad with App Shortcuts; nowhere else is there a switch to open.
    siriAppName && {
      id: 'siri',
      title: 'Siri',
      value: 'Start by voice',
      body: <SiriSection appName={siriAppName} />,
    },
    {
      id: 'rest',
      title: 'Rest timer',
      value: onFor(restOn, writablePeople.length),
      body: (
        <Card size="dense">
          <div style={{ ...explainStyle, marginBottom: 16 }}>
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {writablePeople.map((person) => (
              <SwitchRow key={person.id} label={person.name}>
                <Switch
                  label={`Rest timer for ${person.name}`}
                  checked={person.restTimerEnabled ?? true}
                  onChange={(value) => guardedRestTimerToggle(person.id, value)}
                  disabled={pendingRestPerson === person.id || !online}
                  pending={pendingRestPerson === person.id}
                  title={online ? undefined : 'Changing this needs a connection.'}
                />
              </SwitchRow>
            ))}
          </div>
        </Card>
      ),
    },
    canSpeak() && {
      id: 'voice',
      title: 'Voice cues',
      value: speaksSteps ? 'On' : 'Off',
      body: (
        <Card size="dense">
          <SpokenSwitch />
          <div style={explainStyle}>
            As each rest starts, Huddle says the next exercise, so you don&rsquo;t have to look at the screen. Only
            this device speaks. To turn it on or off during a routine, tap Routine at the top of the screen.
          </div>
          <div style={{ ...explainStyle, marginBottom: 0 }}>
            <strong>Can&rsquo;t hear it?</strong> Check your volume and silent mode.{' '}
            {isNativeApp()
              ? 'With the screen locked, Huddle speaks through its notifications, so allow those. If you\u2019re wearing an Apple Watch, they go to your wrist instead and a locked iPhone stays quiet.'
              : 'In a browser, Huddle speaks only while it\u2019s open on screen, not with the screen locked or in another app.'}
          </div>
        </Card>
      ),
    },
    {
      id: 'steppers',
      title: 'Plus and minus buttons',
      value:
        writablePeople.length === 1
          ? `${Number(writablePeople[0].weightIncrement ?? DEFAULT_WEIGHT_INCREMENT)} ${unit} · ${Number(writablePeople[0].durationIncrementSeconds ?? DEFAULT_DURATION_INCREMENT_SECONDS)}s`
          : 'Per person',
      body: (
        <Card size="dense">
          <div style={{ ...explainStyle, marginBottom: 16 }}>
            How far one tap of &minus; or + moves the weight and the time on the Log screen. Press and
            hold a button to run through the numbers quickly.
          </div>
          {/* Filtered exactly like the rest timer, and for the same reason: how big a jump somebody
              else takes is not information a member needs, and a column of greyed controls for
              other people invites "why can't I change this?". Their own stays interactive. */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {writablePeople.map((person) => {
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
      ),
    },
    // A trainer decides this for their clients, so a client has no row (PersonService#setSuggestWeights).
    !trainersCall && {
      id: 'suggestions',
      title: 'Suggested weights',
      value: onFor(suggestOn, writablePeople.length),
      body: (
        <Card size="dense">
          <div style={{ ...explainStyle, marginBottom: 16 }}>
            When you hit every set of a target in your last workout, Log offers one step more, using your
            weight step from Plus and minus buttons. For light weights it offers one more rep. It never changes a number
            until you tap it, and never suggests going down.
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {writablePeople.map((person) => (
              <SwitchRow key={person.id} label={person.name}>
                <Switch
                  label={`Suggested weights for ${person.name}`}
                  checked={person.suggestWeights === true}
                  onChange={(value) => guardedSuggestWeights(person.id, value)}
                  disabled={pendingSuggestPerson === person.id || !online}
                  pending={pendingSuggestPerson === person.id}
                  title={online ? undefined : 'Changing this needs a connection.'}
                />
              </SwitchRow>
            ))}
          </div>
        </Card>
      ),
    },
    // A member can't say they are an adult, so theirs shows once it is on, to turn off (BodyWeightService#track).
    bodyWeightPeople.length > 0 && {
      id: 'body-weight',
      title: 'Body weight',
      value: onFor(bodyWeightCount, bodyWeightPeople.length),
      body: (
        <Card size="dense">
          <div style={{ ...explainStyle, marginBottom: 16 }}>
            Optional, and for adults only: a private page for what you weigh, in the account menu. Only that
            person, and anyone who logs for them, can see it, and connected AI apps can&rsquo;t read it.
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {bodyWeightPeople.map((person) => (
              <SwitchRow key={person.id} label={person.name}>
                <Switch
                  label={`Body weight for ${person.name}`}
                  checked={person.bodyWeightOn === true}
                  onChange={(value) => askBodyWeight(person, value)}
                  disabled={!online}
                  title={online ? undefined : 'Changing this needs a connection.'}
                />
              </SwitchRow>
            ))}
          </div>
        </Card>
      ),
    },
    {
      id: 'plates',
      title: 'Your plates',
      value: platesValue,
      ownerOnly: !isOwner,
      body: (
        <Card size="dense">
          <div style={{ ...explainStyle, marginBottom: 16 }}>
            On an exercise with a bar, How-to shows which plates go on each side for the weight on screen. One
            list for everyone in the {vocab.account}. Each person sets their own bar in the exercise&rsquo;s
            Customize.
          </div>
          {isOwner ? <HouseholdPlates /> : ownerValue(platesValue)}
        </Card>
      ),
    },
    healthAccess !== 'none' && writablePeople.length > 0 && {
      id: 'health',
      title: 'Apple Health',
      value: healthValue(healthAccess, healthSaving.personId, writablePeople),
      body: <HealthSection people={writablePeople} access={healthAccess} onAccess={setHealthAccess} />,
    },
    {
      id: 'tags',
      title: 'Tags',
      value: tagsLoading ? null : String(tags.length),
      body: (
        <Card size="dense">
          <div style={explainStyle}>
            {tagsIntro}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', marginBottom: 'var(--space-4)' }}>
            {tagsLoading && [88, 64, 104, 72].map((w, i) => <Skeleton key={i} width={w} height={34} radius={999} />)}
            {!tagsLoading &&
              tags.map((t) => (
                <div key={t.id} style={!isMember || t.deletable ? categoryChipStyle : { ...categoryChipStyle, paddingRight: 14 }}>
                  <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{t.name}</span>
                  {/* An owner may always delete any tag. A member may delete only one they created
                      AND that nobody else has applied yet; the server decides it: `t.deletable` is
                      TagDto's own answer to "would DELETE succeed for me right now". Hidden rather
                      than disabled -- see ProfileTab for why. */}
                  {(!isMember || t.deletable) && (
                    <OfflineDisabledWrap message="Deleting a tag needs a connection.">
                      <button
                        onClick={() => openConfirm("It will be removed from every exercise and routine it's applied to.", () => guardedDeleteTag(t), { title: `Delete tag "${t.name}"?` })}
                        aria-label={`Delete tag ${t.name}`}
                        className="tag-chip-delete"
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

          {!isPrivateClient && (
            <>
              {/* A form, so Enter adds the tag the way it does in any form (1.5 test pass: only the Add
                  button did). The guarded handler is the one path either way, offline refusal included. */}
              <form
                style={{ display: 'flex', gap: 'var(--space-2)' }}
                onSubmit={(e) => {
                  e.preventDefault();
                  guardedAddTag();
                }}
              >
                <input
                  value={newTagName}
                  onChange={(e) => {
                    setNewTagName(e.target.value);
                    if (tagNameError) setTagNameError(false);
                  }}
                  placeholder="New tag name"
                  // 16px avoids iOS Safari's input-zoom. minWidth 0: a text field's default minimum
                  // (about 20 characters) pushed Add 6px off a 320px screen (Duet, Dec 13).
                  style={{
                    flex: 1,
                    minWidth: 0,
                    padding: '12px 14px',
                    border: `1px solid ${tagNameError ? 'var(--color-danger)' : 'var(--color-border)'}`,
                    borderRadius: 'var(--radius-md)',
                    fontSize: 16,
                  }}
                />
                <OfflineDisabledWrap message="Adding a tag needs a connection.">
                  <Button variant="dark" type="submit">
                    Add
                  </Button>
                </OfflineDisabledWrap>
              </form>
              {tagNameError && (
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-danger)', marginTop: 6 }}>Enter a tag name.</div>
              )}
            </>
          )}
        </Card>
      ),
    },
    // The email's "Turn these off" link opens this page (EmailService.sendFromTrainer).
    hearsFromTrainer && {
      id: 'reminders',
      title: `${capitalize(vocab.owner)} reminders`,
      value: trainerMessages ? (trainerMessages.on ? 'On' : 'Off') : null,
      body: <TrainerMessagesSection />,
    },
    // Every login, not only the owner: a member can connect an AI app to their own training, and
    // anyone an AI app reads must be able to see it here (the handbook says so). Listed only where
    // the connector is switched on, as the section itself renders nothing otherwise.
    client?.aiConnections && {
      id: 'ai',
      title: 'Connected AI apps',
      value: null,
      body: <AiConnectionsSection bare />,
    },
    // The whole Data page is household-wide: the export is EVERY person's history in one file
    // (EXPORT_ACCOUNT_DATA) and the import writes in bulk (IMPORT_DATA). Both are owner-only, and
    // both 403 for a member, so the page is not listed rather than shown with two dead buttons.
    //
    // A member is NOT locked out of their own data -- per-person export lives on History and follows
    // VIEW. Keeping the two apart is the point: "members can see everyone" must not quietly become
    // "any member can walk out with the household's complete history in one click".
    isOwner && {
      id: 'data',
      title: 'Data',
      value: null,
      body: (
        <Card size="dense">
          <div style={explainStyle}>
            Download a CSV of every set ever logged, for every person on this account. One file per person, zipped together.
          </div>
          <OfflineDisabledWrap message="Exporting needs a connection.">
            <Button
              onClick={downloadAllPeopleZip}
              disabled={!anyoneHasLoggedData}
              fullWidth
            >
              Export all data
            </Button>
          </OfflineDisabledWrap>
          {!anyoneHasLoggedData && (
            <div style={{ fontSize: 13, color: 'var(--color-muted)', marginTop: 8 }}>Nothing to export yet.</div>
          )}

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
            <PlusLock label="Import data" feature="import" />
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
                      <Facts
                        parts={[
                          batch.personName,
                          formatDateLabel(toLocalDateStr(batch.createdAt)),
                          `${batch.setCount.toLocaleString('en-US')} ${batch.setCount === 1 ? 'set' : 'sets'}`,
                          batch.undoneAt && 'undone',
                        ]}
                      />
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
      ),
    },
  ].filter(Boolean);

  const open = sectionId ? sections.find((x) => x.id === sectionId) : null;

  return (
    <div>
      {open ? (
        // A setting's own page: back to the list, its name, then its control and explanation.
        <>
          <PageTopbar onBack={goBack} title={open.title} as="h2" />
          {open.body}
        </>
      ) : (
        <>
          <PageTopbar onBack={goBack} title="App settings" />
          {/* An unknown address (a link to a page this login doesn't get, like Data for a member)
              lands here, on the list, rather than on a blank page. */}
          <nav aria-label="App settings" className="settings-list">
            {sections.map((section) => (
              <Link key={section.id} to={`/app/settings/${section.id}`} className="settings-row pressable">
                <span className="settings-row-text">
                  <span className="settings-row-name">{section.title}</span>
                  {section.ownerOnly && <span className="settings-row-sub">{setByOwner}</span>}
                </span>
                {section.value != null && <span className="settings-row-value">{section.value}</span>}
                <IconChevronRight size={18} aria-hidden="true" />
              </Link>
            ))}
          </nav>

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

          {/* The build stamp: the first thing any support conversation needs, so it belongs
              somewhere you can just go and look. */}
          <SectionLabel>About</SectionLabel>
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-muted)', marginBottom: 'var(--space-6)' }}>
            <div>Huddle · {APP_BUILD}</div>
            {/* The app's one trademark claim, kept here rather than as a ™ on the sign-in lockup or
                the header. Same sentence as the marketing footer (marketing.md); ™ becomes ®
                everywhere together once the registration issues. */}
            <div style={{ fontSize: 'var(--text-xs)', marginTop: 'var(--space-1)' }}>
              Huddle™ and the Huddle logo are trademarks of Starner Consulting Co.
            </div>
            <RestAlertLog />
          </div>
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
    </div>
  );
}

// A setting's switch with its name beside it (N14).
function SwitchRow({ label, children }) {
  return (
    <div className="settings-switch-row">
      <span className="settings-switch-label">{label}</span>
      {children}
    </div>
  );
}

const explainStyle = { fontSize: 14, color: 'var(--color-muted)', marginBottom: 12 };

// Two of these render per person: a row label beside a compact SegmentedToggle, or above it on a
// narrow phone (.settings-pill-row).
function IncrementPills({ rowLabel, options, selected, onSelect, disabled, online }) {
  return (
    <div className="settings-pill-row">
      <div className="settings-pill-label">{rowLabel}</div>
      <SegmentedToggle
        ariaLabel={rowLabel}
        className="seg-compact"
        options={options}
        value={selected}
        onChange={onSelect}
        disabled={disabled}
        title={online ? undefined : 'Changing this needs a connection.'}
      />
    </div>
  );
}

// The privacy pair, in the order it has always been shown. (The Off/On pairs are switches now.)
const PRIVACY_OPTIONS = [
  { value: false, label: 'Private' },
  { value: true, label: 'Shared' },
];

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
  padding: '2px 0 2px 14px',
  minHeight: 44,
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: 999,
  fontSize: 14,
  fontWeight: 'var(--weight-semibold)',
  // One long tag wraps inside its chip rather than widening the page (Duet, 2026-12-18).
  maxWidth: '100%',
  boxSizing: 'border-box',
};

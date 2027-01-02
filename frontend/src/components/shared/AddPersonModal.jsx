import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getSubscription } from '../../api/billing';
import { queryKeys } from '../../api/queryKeys';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { useBillingChannel } from '../../hooks/useBillingChannel';
import { accountVocab } from '../../utils/accountVocab';
import { addPerson } from '../../api/people';
import { addAndInviteLogin } from '../../api/logins';
import { isOfflineError } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useAppState } from '../../context/AppStateContext';
import { queryClient } from '../../lib/queryClient';
import Modal from './Modal';
import { cancelButtonStyle } from './ConfirmDialog';
import Button from './Button';
import { emailProblem } from '../auth/emailProblem';
import { NewPersonCircle } from './PersonCircle';
import PersonColorGrid from './PersonColorGrid';
import PlusLock from './PlusLock';
import { useWorkoutRunning } from '../../hooks/useWorkoutRunning';
import { colorByKey, nextPersonColor } from '../../utils/personColors';
import { FIELD_LIMITS } from '../../utils/fieldLimits';
import { planIncludes } from '../../utils/planFeatures';

/**
 * Add a person -- and optionally hand them a login in the same motion.
 *
 * The same sheet from the person bar and from Profile's People list (Nate, 2026-12-30). Left empty, Email is
 * exactly the plain add. Filled in, the name and address go to `addAndInviteLogin` as ONE request -- see
 * that function's header for why two calls would leave an orphan person behind on every refused
 * invitation. Where the plan has no member logins, the field rests behind the Plus lock, and adding someone is
 * the same without it; while anyone is working out it isn't there at all.
 *
 * `sheet` names whose sheet this is and `left` is what was typed before a tap on that lock: useReopen.js. Opened
 * without one (the end of a workout, or nobody selected yet), it asks for a name and a color and nothing else.
 */
export default function AddPersonModal({ onClose, stay = false, onAdded, sheet, left }) {
  const { people, refreshPeople, account } = useAuth();
  const { isOwner } = useAccountAccess();
  const { selectPerson } = useAppState();
  const { showToast } = useUI();
  const [name, setName] = useState(left?.name ?? '');
  const [email, setEmail] = useState('');
  const [nameError, setNameError] = useState(false);
  const [emailError, setEmailError] = useState(null);
  // The first color nobody has, until they pick one. The grid stays behind Change: the name field raises
  // the keyboard, and an open grid would push Add off a small phone.
  const [pickedColor, setPickedColor] = useState(left?.color ?? null);
  const [choosingColor, setChoosingColor] = useState(false);
  const color = pickedColor ?? nextPersonColor(people ?? []);
  const { run } = useGatedMutation();
  // A trainer whose plan is full is told before filling the form in (Duet, 2026-12-25). Only the owner's
  // subscription carries the number, and only it shows here; everybody else hears it from the server,
  // whose refusal shows the same way (`refused`). One client place is everyone but the owner, as
  // QuotaService counts them.
  const { data: subscription } = useQuery(
    { queryKey: queryKeys.subscription(), queryFn: getSubscription, enabled: isOwner && account?.plan === 'PRO' },
    queryClient,
  );
  const seats = isOwner && account?.plan === 'PRO' ? (subscription?.clientSeats ?? null) : null;
  const [refused, setRefused] = useState(null);
  const planFull =
    seats !== null && (people?.length ?? 0) > seats && name === ''
      ? `Your plan covers ${seats} ${accountVocab(account?.vocab).member}${seats === 1 ? '' : 's'}, and all ${seats} places are taken. Move up a plan to add more.`
      : null;
  const full = refused ?? planFull;
  const offerLogin = Boolean(sheet) && planIncludes(account?.plan, 'MEMBER_LOGINS');
  const workoutRunning = useWorkoutRunning();
  const locked = Boolean(sheet) && !offerLogin && !workoutRunning;
  const inviting = offerLogin && email.trim() !== '';
  const trimmedName = name.trim();
  // A long name would push the line to three.
  const loginFor = `So ${trimmedName && trimmedName.length < 16 ? trimmedName : 'they'} can sign in on their own device.`;

  // ⚠️ THE ROSTER DERIVES FROM PEOPLE TOO, and it is account-shared rather than person-keyed --
  // same reasoning as the set-logging invalidation in queryClient.js (see its comment), except
  // this gap was in the OTHER direction: offlineCacheWarm had already cached the roster from
  // before this person existed, so a trainer who added a client and immediately checked their
  // roster saw it as though the client were not there -- for up to a minute, with nothing on
  // screen looking wrong. Prefix, because the key carries a weeks window this caller cannot know.
  async function afterAdd() {
    await refreshPeople();
    queryClient.invalidateQueries({ queryKey: ['roster'] });
    // Plan's "12 of 15 clients", and the full-plan notice above, count people too.
    queryClient.invalidateQueries({ queryKey: queryKeys.subscription() });
    await onAdded?.();
  }

  // A full plan replaces the form, which could never go through. What the server says about the address (it is
  // already on this account) stays under its box: a toast is behind the sheet. Anything else is a toast.
  function showRefusal(message, error) {
    if (error?.status === 403) setRefused(message);
    else if (inviting && !isOfflineError(error)) setEmailError(message);
    else showToast(message, { tone: 'error' });
  }

  // Tier-3: adding a person is not idempotent, so it is gated rather than queued -- a replay would
  // create duplicate people. Previously it had neither the gate nor an error path.
  const addPlain = run(
    async (trimmed) => {
      const person = await addPerson(trimmed, color);
      await afterAdd();
      // `stay`: from a page that isn't finished with the person on it yet (timed/TimedFinish.jsx).
      if (stay) showToast(`${person.name ?? trimmed} is added`);
      else selectPerson(person.id);
      onClose();
    },
    {
      offlineMessage: 'Adding a person needs a connection.',
      errorMessage: "Couldn't add that person.",
      // The refusal that reaches a person here is the plan's limit ("Your plan covers 5 clients.
      // Move up a plan to add more."), written for them by QuotaService. Without it a full plan
      // read as a fault (Duet, 2026-12-18, F15).
      showServerMessage: true,
      onError: showRefusal,
    },
  );

  // Not followed by selectPerson: the owner is setting somebody else up to sign in on their own
  // device, and is still on Profile managing logins -- switching the whole app to that person would
  // be a surprise with no reason behind it.
  const addWithLogin = run(
    async (trimmed, address) => {
      await addAndInviteLogin(trimmed, address, color);
      await afterAdd();
      showToast('Invite sent');
      onClose();
    },
    {
      offlineMessage: 'Sending an invite needs a connection.',
      errorMessage: "Couldn't add that person.",
      // The refusals are written for a person: that address is already on this account, or the
      // plan does not include member logins.
      showServerMessage: true,
      onError: showRefusal,
    },
  );

  function handleAdd() {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError(true);
      return undefined;
    }
    const problem = inviting ? emailProblem(email) : null;
    if (problem) {
      setEmailError(problem);
      return undefined;
    }
    // Trimmed -- a trailing space pasted from a contacts app must not become part of the address.
    return inviting ? addWithLogin(trimmed, email.trim()) : addPlain(trimmed);
  }

  if (full) return <PlanFull message={full} onClose={onClose} canSeePlans={isOwner && account?.plan === 'PRO'} />;

  return (
    <Modal width={380} onClose={onClose} title="Add a person">
      {/* A form so Return in either field adds, the way it does everywhere else. The browser's own
          implicit submission clicks the form's submit button (Add), so Return and a tap take the
          SAME path -- Add's onClick, with Button's double-tap guard. The form only stops the page
          reloading. */}
      <form noValidate onSubmit={(e) => e.preventDefault()}>
      <input
        id="add-person-name"
        aria-label="Name"
        autoFocus
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          if (nameError) setNameError(false);
        }}
        placeholder="Name"
        maxLength={FIELD_LIMITS.personName}
        style={{ ...inputStyle, borderColor: nameError ? 'var(--color-danger)' : 'var(--color-border)', marginBottom: nameError ? 6 : 16 }}
      />
      {nameError && (
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-danger)', marginBottom: 16 }}>Enter a name.</div>
      )}
      <div className="color-preview">
        <NewPersonCircle name={name} colorKey={color} size={40} />
        <div>
          <strong>{colorByKey(color).name}</strong>
          <p>{name.trim() ? `${name.trim()}\u2019s color` : 'Profile color'}</p>
        </div>
        <button
          type="button"
          className="color-preview-change pressable"
          aria-label={choosingColor ? 'Done choosing a color' : 'Change color'}
          onClick={() => setChoosingColor((open) => !open)}
        >
          {choosingColor ? 'Done' : 'Change'}
        </button>
      </div>
      {choosingColor && (
        <div style={{ marginBottom: 'var(--space-5)' }}>
          <PersonColorGrid value={color} onPick={setPickedColor} />
        </div>
      )}
      {locked && (
        <>
          <PlusLock
            label="Email"
            feature="logins"
            reopen={{ sheet, name, color: pickedColor }}
            onLeave={onClose}
          />
          <p className="field-why">{loginFor}</p>
        </>
      )}
      {offerLogin && (
        <>
          <input
            id="add-person-email"
            // Back from an upgrade, the name is there already: this is what they came for.
            data-autofocus={left ? '' : undefined}
            type="email"
            autoComplete="off"
            placeholder="Email (optional)"
            aria-label="Email (optional)"
            value={email}
            aria-invalid={Boolean(emailError) || undefined}
            aria-describedby={emailError ? 'add-person-email-error' : undefined}
            onChange={(e) => {
              setEmail(e.target.value);
              setEmailError(null);
            }}
            style={{ ...inputStyle, borderColor: emailError ? 'var(--color-danger)' : 'var(--color-border)', marginBottom: 0 }}
          />
          {emailError && (
            <div id="add-person-email-error" role="alert" style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-danger)', marginTop: 6 }}>
              {emailError}
            </div>
          )}
          {/* The same promise the Profile screen, the invitation email and the privacy policy carry,
              stated at the moment somebody decides to hand out a login. */}
          <p className="field-why">
            {inviting
              ? 'We\u2019ll email them a link to choose their own password. You\u2019ll see their workouts and can remove their login, but never see or set their password.'
              : loginFor}
          </p>
          {inviting && <p className="field-why">If they&rsquo;re under 13, set this up with a parent or guardian.</p>}
        </>
      )}
      <div style={{ display: 'flex', gap: 10 }}>
        <button type="button" onClick={onClose} style={cancelButtonStyle}>
          Cancel
        </button>
        <Button
          type="submit"
          onClick={handleAdd}
          style={{
            flex: 1,
            padding: 14,
            background: 'var(--color-accent-strong)',
            color: '#fff',
            border: 'none',
            borderRadius: 'var(--radius-md)',
            fontSize: 15,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          {inviting ? 'Add and send invite' : 'Add'}
        </Button>
      </div>
      </form>
    </Modal>
  );
}

function PlanFull({ message, onClose, canSeePlans }) {
  const navigate = useNavigate();
  // Nowhere to send them where the App Store allows no route to a plan (useBillingChannel).
  const channel = useBillingChannel();
  const seePlans = canSeePlans && channel !== 'none';
  return (
    <Modal width={360} onClose={onClose} title="Add a person">
      <p style={{ margin: '0 0 var(--space-5)', lineHeight: 1.5 }}>{message}</p>
      <div style={{ display: 'flex', gap: 'var(--space-3)' }}>
        <button type="button" onClick={onClose} style={cancelButtonStyle}>
          {seePlans ? 'Not now' : 'Close'}
        </button>
        {seePlans && (
          <Button
            variant="primary"
            style={{ flex: 1 }}
            onClick={() => {
              onClose();
              navigate('/app/billing');
            }}
          >
            See plans
          </Button>
        )}
      </div>
    </Modal>
  );
}

const inputStyle = {
  width: '100%',
  boxSizing: 'border-box',
  padding: 14,
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  fontSize: 16,
};

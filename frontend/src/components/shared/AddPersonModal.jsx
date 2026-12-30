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
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import { useGatedMutation } from '../../hooks/useGatedMutation';
import { useAppState } from '../../context/AppStateContext';
import { queryClient } from '../../lib/queryClient';
import Modal from './Modal';
import { cancelButtonStyle } from './ConfirmDialog';
import Button from './Button';
import { NewPersonCircle } from './PersonCircle';
import PersonColorGrid from './PersonColorGrid';
import { colorByKey, nextPersonColor } from '../../utils/personColors';
import { FIELD_LIMITS } from '../../utils/fieldLimits';

/**
 * Add a person -- and, from Profile, optionally hand them a login in the same motion.
 *
 * `offerLogin` is passed only by Profile's People list, and only when the plan includes member
 * logins: it adds an optional Email field. Left empty, this is exactly the plain add the person bar
 * has always done. Filled in, the name and address go to `addAndInviteLogin` as ONE request -- see
 * that function's header for why two calls would leave an orphan person behind on every refused
 * invitation. The person bar never passes it: it is a quick switcher, not where logins are managed.
 */
export default function AddPersonModal({ onClose, offerLogin = false, stay = false, onAdded }) {
  const { people, refreshPeople, account } = useAuth();
  const { isOwner } = useAccountAccess();
  const { selectPerson } = useAppState();
  const { showToast } = useUI();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [nameError, setNameError] = useState(false);
  // The first color nobody has, until they pick one. The grid stays behind Change: the name field raises
  // the keyboard, and an open grid would push Add off a small phone.
  const [pickedColor, setPickedColor] = useState(null);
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
  const inviting = offerLogin && email.trim() !== '';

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

  // A full plan replaces the form, which could never go through; anything else (that address is taken)
  // is a toast over the form, still filled in.
  function showRefusal(message, error) {
    if (error?.status === 403) setRefused(message);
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
    // Trimmed -- a trailing space pasted from a contacts app must not become part of the address.
    return inviting ? addWithLogin(trimmed, email.trim()) : addPlain(trimmed);
  }

  if (full) return <PlanFull message={full} onClose={onClose} canSeePlans={isOwner && account?.plan === 'PRO'} />;

  return (
    <Modal width={offerLogin ? 380 : 360} onClose={onClose} title="Add a person">
      {/* A form so Return in either field adds, the way it does everywhere else. The browser's own
          implicit submission clicks the form's submit button (Add), so Return and a tap take the
          SAME path -- Add's onClick, with Button's double-tap guard. The form only stops the page
          reloading. */}
      <form onSubmit={(e) => e.preventDefault()}>
      {offerLogin && (
        <label htmlFor="add-person-name" style={labelStyle}>Name</label>
      )}
      <input
        id="add-person-name"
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
      {offerLogin && (
        <>
          <label htmlFor="add-person-email" style={labelStyle}>
            Email <span style={{ fontWeight: 'var(--weight-normal)' }}>(optional)</span>
          </label>
          <input
            id="add-person-email"
            type="email"
            autoComplete="off"
            placeholder="them@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={{ ...inputStyle, marginBottom: 8 }}
          />
          {/* The same promise the Profile screen, the invitation email and the privacy policy carry,
              stated at the moment somebody decides to hand out a login. */}
          <p style={hintStyle}>
            Add an email to send them their own login. They&rsquo;ll choose their own password.
            You&rsquo;ll be able to see their workouts and remove their login, but never see
            or set their password.
          </p>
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
            background: 'var(--color-accent)',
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

// Matches ImportDataModal's field label rather than the uppercase treatment on the auth pages.
const labelStyle = {
  display: 'block',
  marginBottom: 6,
  fontSize: 13,
  fontWeight: 700,
  color: 'var(--color-muted)',
};

const hintStyle = {
  margin: '0 0 18px',
  fontSize: 13,
  lineHeight: 1.5,
  color: 'var(--color-muted)',
};

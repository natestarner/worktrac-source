import { useState } from 'react';
import SectionLabel from '../shared/SectionLabel';
import { useAuth } from '../../context/AuthContext';
import DeleteAccountModal from './DeleteAccountModal';
import OfflineDisabledWrap from '../shared/OfflineDisabledWrap';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import ChangePasswordSection from './ChangePasswordSection';
import ChangeEmailModal from './ChangeEmailModal';
import RenameAccountModal from './RenameAccountModal';
import { useUI } from '../../context/UIContext';
import SignInMethodsSection from './SignInMethodsSection';
import PeopleSection from './PeopleSection';
import { accountVocab, capitalize } from '../../utils/accountVocab';
import BackLink from '../shared/BackLink';
import PageTitle from '../shared/PageTitle';
import { useGoBack } from '../../hooks/useGoBack';
import PersonCircle from '../shared/PersonCircle';
import { OwnPersonSheet } from './PersonBlocks';
import { usePlayPeople } from '../timed/playPeople';
import { colorByKey } from '../../utils/personColors';

export default function ProfileTab() {
  const { user, account, people, refreshPeople } = useAuth();
  const { isMember, isManager, isOwner, selfPersonId, ownerName, canWritePerson } = useAccountAccess();
  // Everyone who is not the owner gets their OWN identity card, the owner's name, and the
  // transparency sentence -- a trusted member (isManager) is no more the account holder than a
  // member is. Before MANAGER was assignable this was `isMember`, which would have shown a trusted
  // member the owner's name under "Account holder" and called them "Account owner".
  const isNotOwner = isMember || isManager;
  // Family nouns when the account carries none -- an auth snapshot written before `vocab` existed
  // is the common case for a browser that has not reloaded across the deploy.
  const vocab = accountVocab(account?.vocab);
  const goBack = useGoBack();
  const primary = people.find((p) => p.isPrimary);
  const self = people.find((p) => String(p.id) === String(selfPersonId));
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [showChangeEmail, setShowChangeEmail] = useState(false);
  const [editingSelf, setEditingSelf] = useState(false);
  const [renamingAccount, setRenamingAccount] = useState(false);
  const { showToast } = useUI();
  const personOf = usePlayPeople();
  // Somebody with their own login changes their own name and color here: a plain member never sees the
  // People list. The owner's are changed there. Both rows open the one sheet, which works offline (its
  // own controls say when they need a connection).
  const canEditSelf = isNotOwner && self != null && canWritePerson(self.id);
  return (
    <div>
      <BackLink onClick={goBack}>&larr; Back</BackLink>
      <PageTitle>Profile</PageTitle>

      {/* "Account holder" is the owner's framing and is actively wrong for a member: user.email
          is the MEMBER's own address, so that heading would sit above their email describing
          somebody else. A member gets their own identity instead.

          A member also sees WHO the owner is -- MembershipDto.ownerName, resolved for members only.
          It answers "who do I ask?", and it is what makes the refusals elsewhere actionable. */}
      <SectionLabel>{isNotOwner ? 'You' : 'Account holder'}</SectionLabel>
      <div style={cardStyle}>
        <Field
          label="Name"
          value={isNotOwner ? self?.name : primary?.name}
          action={canEditSelf && <ChangeButton label="Change name" onClick={() => setEditingSelf(true)} />}
        />
        {canEditSelf && (
          <Field
            label="Color"
            value={(
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <PersonCircle personId={self.id} size={24} />
                {colorByKey(personOf(self.id).colorKey).name}
              </span>
            )}
            action={<ChangeButton label="Change color" onClick={() => setEditingSelf(true)} />}
          />
        )}
        {/* AccountRole spelled out in the same plain language the People list and the handbook use
            ("Enable login", never "OWNER"/"MEMBER") -- this is the one place a person can just
            look up which they are, rather than inferring it from which controls are missing. */}
        {/* ⚠️ Deliberately NOT routed through accountVocab. This names the ROLE, not the account
            type, and "Member"/"Account owner" is the same plain language the People list and the
            handbook use -- making this one screen say "Client" while the handbook says "Member"
            trades a small gain here for a contradiction across two documents. The account-shaped
            nouns below DO move with the tier, because those describe the account. */}
        {/* "Trusted member" on a family account, "Assistant" on Pro -- vocab.manager, because the
            ROLE is named by the account here (the user chose "Trusted" for families and kept Pro's
            own word). Member/Account owner stay literal, per the note above. */}
        <Field label="Role" value={isManager ? capitalize(vocab.manager) : isMember ? 'Member' : 'Account owner'} />
        {/* Sign up names the account after its owner without asking, so this is where it gets a name of its own. */}
        <Field
          label={capitalize(vocab.account)}
          value={account?.name}
          action={isOwner && (
            <OfflineDisabledWrap message={`Renaming your ${vocab.account} needs a connection.`}>
              <ChangeButton label={`Rename ${vocab.account}`} onClick={() => setRenamingAccount(true)} />
            </OfflineDisabledWrap>
          )}
        />
        {/* Every role changes its OWN sign-in email (CHANGE_OWN_EMAIL), the way every role changes
            its own password. Online-only: confirming mints a session. The visible word is "Change"
            and the name is "Change email", so the password card's "Change" stays unique to exact
            selectors. */}
        <Field
          label="Email"
          value={user?.email}
          last={!isNotOwner}
          action={(
            <OfflineDisabledWrap message="Changing your email needs a connection.">
              <ChangeButton label="Change email" onClick={() => setShowChangeEmail(true)} />
            </OfflineDisabledWrap>
          )}
        />
        {/* Only a member sees this, and only a member needs it: it answers "who do I ask?", and it
            is the same person the refusals elsewhere in the app tell them to ask. ownerName is null
            for an owner by design, so this row simply does not render for them. */}
        {isNotOwner && <Field label={capitalize(vocab.owner)} value={ownerName} last />}
      </div>

      {/* The transparency line. Deliberately plain, deliberately above everything else a member can
          do here, and deliberately the SAME sentence the invite email carries -- for a teenager
          with their own login this is the whole trust story, and it must not read differently
          depending on where they meet it.

          ⚠️ If the owner's powers ever change, THIS SENTENCE changes with them. It is the reason
          the owner gets invite/revoke controls but no password-setting control.

          ⚠️ THE LAST SENTENCE IS VERBATIM AND MUST STAY THAT WAY. Only the NOUN moves with the
          tier ("owns this household" / "owns this practice"), because a trainer's client reading
          "household" is being told something false about a relationship they are paying for. The
          password promise itself does not vary by tier, by role or by plan: there is no
          CHANGE_ANY_PASSWORD, and a trainer must not be able to impersonate a client any more than
          a parent may impersonate a teenager. Same sentence in the invite email, the handbook and
          the privacy policy -- see member-access.md. */}
      {/* A trusted member gets the same sentence, verbatim: the owner can still see their workouts
          and remove their login, and still cannot touch their password. */}
      {isNotOwner && (
        <div style={transparencyStyle}>
          {ownerName || 'The account owner'} owns this {vocab.account}. They can see your workouts
          and can remove your login. <strong>They cannot see or set your password.</strong>
        </div>
      )}

      {/* Above the household-management split on purpose: this is the one thing on this screen
          every role can do, and for a member it is the ONLY thing. Putting it below would bury a
          member's single action under a block that renders nothing for them. */}
      <ChangePasswordSection />
      {/* Every role's own Apple / Google sign-in, beside the password for the same reason: a way
          into THIS login. Renders nothing where no provider is configured and none is connected. */}
      <SignInMethodsSection />

      {/* Everything below is household management, which is MANAGE_PEOPLE / DELETE_ACCOUNT and
          therefore owner-only. Hidden rather than disabled: a member has no path to any of it, so
          showing a greyed-out roster of controls they can never use is noise that also invites
          "why not?". Disabling is for something you could do under other circumstances -- see
          ReadOnlyWrap, which is exactly that case.

          The server refuses all of it regardless (PersonController's MANAGE_PEOPLE, and
          AccountController's DELETE_ACCOUNT); this only stops the client offering it. */}
      {!isMember && (
        <>
      <PeopleSection
        plan={account?.plan}
        vocab={vocab}
        membersSeeEveryone={account?.membersSeeEveryone}
        people={people}
        refreshPeople={refreshPeople}
        isOwner={isOwner}
        canWritePerson={canWritePerson}
      />

      {/* DELETE_ACCOUNT is the owner's alone; a trusted member never sees it. */}
      {isOwner && (
        <>
      <SectionLabel>Danger zone</SectionLabel>
      <div style={cardStyle}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 0',
          }}
        >
          <div>
            <div style={{ fontSize: 15, fontWeight: 600 }}>Delete account</div>
            <div style={{ fontSize: 13, color: 'var(--color-muted)' }}>
              Permanently deletes all data for everyone on this account.
            </div>
          </div>
          <OfflineDisabledWrap message="Deleting your account needs a connection.">
            <button onClick={() => setShowDeleteAccount(true)} style={deleteLinkStyle}>
              Delete
            </button>
          </OfflineDisabledWrap>
        </div>
      </div>
        </>
      )}

        </>
      )}

      {showDeleteAccount && <DeleteAccountModal onClose={() => setShowDeleteAccount(false)} />}
      {editingSelf && canEditSelf && <OwnPersonSheet person={self} onClose={() => setEditingSelf(false)} />}
      {renamingAccount && isOwner && (
        <RenameAccountModal noun={vocab.account} name={account?.name ?? ''} onClose={() => setRenamingAccount(false)} />
      )}
      {showChangeEmail && (
        <ChangeEmailModal
          isNotOwner={isNotOwner}
          onClose={() => setShowChangeEmail(false)}
          onChanged={(newEmail) => {
            setShowChangeEmail(false);
            showToast(`Your email is now ${newEmail}. You're still signed in here. Other devices and connected AI apps will need to sign in again.`, { durationMs: 8000 });
          }}
        />
      )}
    </div>
  );
}

// The visible word is "Change" and the name says what, so each stays unique to a selector.
function ChangeButton({ label, onClick, disabled, title, style }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      style={{ ...changeLinkStyle, ...style }}
      aria-label={label}
      className="pressable"
    >
      Change
    </button>
  );
}

function Field({ label, value, last, action }) {
  return (
    <div
      style={{
        padding: '14px 0',
        borderBottom: last ? 'none' : '1px solid var(--color-subtle-bg)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 'var(--space-4)',
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 12, color: 'var(--color-muted)', marginBottom: 4 }}>{label}</div>
        <div style={{ fontSize: 15, fontWeight: 600, overflowWrap: 'anywhere' }}>{value}</div>
      </div>
      {action}
    </div>
  );
}

const changeLinkStyle = {
  background: 'none',
  border: 'none',
  padding: 0,
  minHeight: 44,
  color: 'var(--color-accent-text)',
  fontSize: 14,
  fontWeight: 600,
  cursor: 'pointer',
  flexShrink: 0,
};

const cardStyle = {
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: 16,
  padding: '4px 20px',
  marginBottom: 24,
};


const deleteLinkStyle = { background: 'none', border: 'none', minHeight: 44, color: 'var(--color-danger)', fontSize: 13, fontWeight: 600, cursor: 'pointer' };

const transparencyStyle = {
  fontSize: 13,
  lineHeight: 1.55,
  color: 'var(--color-muted)',
  background: 'var(--color-subtle-bg)',
  borderRadius: 10,
  padding: '12px 14px',
  marginBottom: 24,
};

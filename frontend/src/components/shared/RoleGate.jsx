import { useAuth } from '../../context/AuthContext';
import { useAccountAccess } from '../../hooks/useAccountAccess';
import { accountVocab } from '../../utils/accountVocab';
import EmptyState from './EmptyState';
import BackLink from './BackLink';
import PageTopbar from './PageTopbar';
import { useGoBack } from '../../hooks/useGoBack';

/**
 * A route only some logins should open, reached by address by one who shouldn't (Pro test pass,
 * 2026-12-05: a client could open the trainer's Plan & billing and, on Shared, the Clients list).
 *
 * Says "not for you" plainly rather than letting the screen fail its read, which on the Clients
 * list read like an outage ("Couldn't load ... works offline"). Chrome only: the server still
 * refuses whatever this login may not do. Reads `useAccountAccess`, which fails OPEN for an
 * unknown role, so an offline owner on an old snapshot is never shut out of their own screens.
 *
 * `who`: 'owner' (billing: OWNER only) or 'staff' (the Clients list: OWNER and MANAGER).
 */
export default function RoleGate({ who, children }) {
  const { account } = useAuth();
  const { isOwner, isMember, ownerName } = useAccountAccess();
  const goBack = useGoBack();
  const allowed = who === 'owner' ? isOwner : !isMember;
  if (allowed) return children;

  const vocab = accountVocab(account?.vocab);
  const owner = ownerName || `your ${vocab.owner}`;
  const body =
    who === 'owner'
      ? `${owner} looks after the plan and billing for this ${vocab.account}.`
      : `This list is for ${owner} to keep track of everyone. Your own workouts are on Log and History.`;

  return (
    <div>
      {/* Billing is an account page, a full one; the Clients list keeps the names and the tabs. */}
      {who === 'owner' ? <PageTopbar onBack={goBack} title="Plan & billing" /> : <BackLink onClick={goBack}>&larr; Back</BackLink>}
      <EmptyState title="This screen isn't part of your login" body={body} />
    </div>
  );
}

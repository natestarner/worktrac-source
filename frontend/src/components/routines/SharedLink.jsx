import { useNavigate } from 'react-router-dom';
import { rememberAfterSignIn } from '../../lib/afterSignIn';
import { isNativeApp } from '../../lib/native';
import appStoreBadge from '../../assets/app-store-badge.svg';
import logoLight from '../../assets/huddle-lockup-vertical-onlight.svg';
import logoDark from '../../assets/huddle-lockup-vertical-ondark.svg';
import { authPageStyle } from '../auth/authStyles';
import Button from '../shared/Button';
import CantReach from '../shared/CantReach';
import Card from '../shared/Card';
import EmptyState from '../shared/EmptyState';
import ReportLink from '../shared/ReportLink';
import Skeleton from '../shared/Skeleton';
import { IconClipboardList } from '../shared/icons';
import { ROUTINES_PATH } from './routineRoutes';

// What the pages a shared link opens have in common, a routine's (SharedRoutinePage) and a program's
// (SharedProgramPage): the page standing on its own for somebody signed out, what it says when there is nothing
// to show, and the way in.

// Signed out: the page stands on its own, with no tab bar.
export function PublicPage({ children }) {
  return (
    <div style={{ ...authPageStyle, alignItems: 'flex-start' }}>
      <div className="shared-routine-public">{children}</div>
    </div>
  );
}

// Huddle's name at the top of the cover (Duet loop 4). The cover is dark in both themes, so the lockup is the one
// drawn for a dark ground.
export function CoverLogo() {
  return <img src={logoDark} alt="Huddle" className="shared-cover-logo" />;
}

// The lockup over a page with no cover (a link that isn't active), on the page's own ground.
function PublicLogo() {
  return (
    <picture>
      <source srcSet={logoDark} media="(prefers-color-scheme: dark)" />
      <img src={logoLight} alt="Huddle" className="shared-routine-logo" />
    </picture>
  );
}

// A link with nothing to show yet, or at all (`link`: useSharedLink's answer). `thing`: what it was sent as.
export function LinkTrouble({ link, signedIn, thing }) {
  const navigate = useNavigate();
  const unreached = !link.loading && !link.inactive && !link.busy;
  return (
    <>
      {!signedIn && !unreached && <PublicLogo />}
      {link.loading ? (
        <Card>
          <Skeleton width={200} height={22} style={{ marginBottom: 12 }} />
          <Skeleton width={160} height={14} style={{ marginBottom: 20 }} />
          <Skeleton width="100%" height={120} />
        </Card>
      ) : link.inactive ? (
        <EmptyState
          icon={IconClipboardList}
          title="This link isn't active"
          body="Whoever shared it may have stopped sharing it. Ask them for a new link."
          action={signedIn && <Button onClick={() => navigate(ROUTINES_PATH)}>Go to your routines</Button>}
        />
      ) : link.busy ? (
        <EmptyState
          icon={IconClipboardList}
          title="Too many opens from this network"
          body="Try again in a minute."
          action={<Button onClick={() => link.refetch()}>Try again</Button>}
        />
      ) : (
        <CantReach title="Couldn’t reach Huddle" body={`This shared ${thing} needs a connection the first time. After that it opens without one.`}>
          <Button variant="primary" size="lg" fullWidth onClick={() => link.refetch()}>
            Try again
          </Button>
        </CantReach>
      )}
      {link.inactive && !signedIn && (
        <>
          <WhatIsHuddle />
          <StartBar />
        </>
      )}
    </>
  );
}

// Under what a link opens, for something in it that shouldn't be there (Apple's rule for what other people share).
// The link's own code, so whoever reads the report can open it.
export function ReportSharedLink({ thing, name, path, signedIn }) {
  return (
    <ReportLink signedIn={signedIn} subject={`Reporting a shared ${thing}`} about={[`Shared ${thing}: ${name}`, `Link: ${path}`]}>
      {`Report this ${thing}`}
    </ReportLink>
  );
}

// For someone who has never heard of Huddle (Duet loop 4). The App Store badge is Apple's own, at its
// 40px minimum with its clear space (Apple's App Store marketing guidelines). Not in the App Store app,
// which is already Huddle: there it would link to itself. Decided by platform, through lib/native.
const APP_STORE_URL = 'https://apps.apple.com/us/app/huddle-workout-tracker/id6826555272';

// `beside`: on a live link, its own words for what it opens.
export function WhatIsHuddle({ beside = 'timed routines' }) {
  return (
    <section className="shared-what" aria-labelledby="shared-what-title">
      <h2 id="shared-what-title" className="shared-what-title">What is Huddle?</h2>
      <p className="shared-what-body">
        A workout tracker for the whole family: log sets, run {beside}, and keep everyone&rsquo;s
        training in one place.
      </p>
      {!isNativeApp() && (
        <a className="shared-what-badge" href={APP_STORE_URL} target="_blank" rel="noopener noreferrer">
          <img src={appStoreBadge} alt="Download on the App Store" height="40" />
        </a>
      )}
    </section>
  );
}

// Signed out: both buttons bring the person back to this link once they're in (afterSignIn.js). A new
// account lands here before the welcome and tour (Duet, C: they wait until after Add). `state` names what they
// are about to add for the sign-up page (round 1): only the name, and only in this tab's history state, so
// nothing about the link is stored.
export function SignUpBar({ path, label, state }) {
  const navigate = useNavigate();
  const go = (to) => () => {
    rememberAfterSignIn(path);
    navigate(to, { state });
  };
  return <SignedOutBar label={label} onStart={go('/register')} onSignIn={go('/login')} />;
}

// Signed out on a link that isn't active: a way into Huddle all the same (Nate, 2026-12-26). Nothing to come
// back to, so unlike SignUpBar it doesn't remember this link.
function StartBar() {
  const navigate = useNavigate();
  return (
    <SignedOutBar label="Start free" onStart={() => navigate('/register')} onSignIn={() => navigate('/login')} />
  );
}

// One main button (Duet loop 4), and for someone who already has Huddle, signing in instead.
function SignedOutBar({ label, onStart, onSignIn }) {
  return (
    <div className="routine-page-bar shared-routine-bar">
      <div className="shared-routine-bar-buttons">
        <Button variant="primary" onClick={onStart} style={{ flex: 1 }}>
          {label}
        </Button>
      </div>
      <p className="shared-routine-bar-hint">
        Already have Huddle?{' '}
        <button type="button" className="shared-routine-signin pressable" onClick={onSignIn}>
          Sign in
        </button>
      </p>
    </div>
  );
}

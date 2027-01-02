import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { DISTANCE_METRICS, EXERCISE_METRICS, TIME_METRICS } from '../trends/exerciseMetrics';
import { WEEKLY_METRICS } from '../trends/weeklyMetrics';
import { EXERCISE_LIST_HELP, MUSCLE_MAP_HELP, ROUTINE_LIST_HELP } from '../trends/chartHelp';
import { DEFAULT_REST_TARGET_SECONDS, REST_CEILING_SECONDS } from '../../utils/restTarget';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../context/AuthContext';
import { accountVocab, capitalize } from '../../utils/accountVocab';
import { availableSignInProviders, externalLinkProps, isNativeApp } from '../../lib/native';
import Button from '../shared/Button';
import PageTopbar from '../shared/PageTopbar';
import SearchInput from '../shared/SearchInput';
import { EARLY_ACCESS, hasEarlyAccess } from '../../utils/earlyAccess';
import SiriSetupButton from '../routines/SiriSetupButton';
import { IconChevronDown } from '../shared/icons';
import { useGoBack } from '../../hooks/useGoBack';
import { markWords, searchHelp } from './helpSearch';
import { APP_BUILD } from '../../lib/appBuild';

// The end-user handbook. Invariants + what invalidates them: `.claude/rules/user-facing-help.md`.
//
// This lives INSIDE the app rather than on the marketing site for one reason: it has to work in
// the basement. `huddle.fitness` is a separate origin with no service worker, so a link to it is
// a dead tap at exactly the moment someone is standing at a rack wondering what the green dot
// means. As a route here it rides the app shell's precache (vite.config.js `globPatterns` +
// `navigateFallback`), so it renders with no signal like every other tab.
//
// Eagerly imported, like every other route in App.jsx. React.lazy would trim ~6KB gzipped off the
// initial bundle and introduce the app's only Suspense boundary plus a second route-loading
// mechanism -- against CLAUDE.md's "reuse the existing mechanism" rule, and in an app whose whole
// thesis is offline reliability, a route that fetches a chunk is a strictly worse failure shape
// than one that doesn't.
//
// The per-metric Trends copy is READ FROM the metric tables, never restated -- the same constants
// ChartHelp renders, so the in-app "?" and this page cannot drift apart. chartHelp.test.js already
// asserts every metric carries one. Don't paste that prose in here.

const SECTIONS = [
  { id: 'setup', title: 'Setting up your household', group: 'Getting started' },
  { id: 'people', title: 'Adding and switching people', group: 'Getting started' },
  { id: 'logging', title: 'Logging a set', group: 'During a workout' },
  { id: 'rest', title: 'The rest timer', group: 'During a workout' },
  { id: 'time', title: 'Reps or time', group: 'During a workout' },
  { id: 'own', title: 'Adding your own exercise', group: 'During a workout' },
  { id: 'routines', title: 'Routines', group: 'During a workout' },
  { id: 'history', title: 'History', group: 'Looking back' },
  { id: 'prs', title: 'PRs', group: 'Looking back' },
  { id: 'trends', title: 'Trends', group: 'Looking back' },
  { id: 'family', title: 'Family', group: 'Looking back' },
  { id: 'personal', title: 'Notes, tags and favorites', group: 'Making it yours' },
  { id: 'body-weight', title: 'Body weight', group: 'Making it yours' },
  { id: 'settings', title: 'Settings', group: 'Making it yours' },
  { id: 'logins', title: 'Giving someone their own login', group: 'Making it yours' },
  { id: 'visibility', title: 'What the account owner can see', group: 'Making it yours' },
  { id: 'coaching', title: 'Training clients', group: 'Making it yours' },
  { id: 'plan', title: 'Plans', group: 'Making it yours' },
  { id: 'data', title: 'Import and export', group: 'Making it yours' },
  { id: 'ai', title: 'Asking Claude, ChatGPT or Grok', group: 'Making it yours' },
  { id: 'offline', title: 'Losing the connection', group: 'When things go wrong' },
  { id: 'trouble', title: 'Getting help', group: 'When things go wrong' },
];

const GO_AFTER_MS = 600; // typing has stopped
const restCeilingMinutes = REST_CEILING_SECONDS / 60;

// Folded sections (Duet loop 5, N18): one open at a time, every section still in the DOM (so the
// search, the AI export in helpExport.test.jsx and find-in-page all read the whole handbook), and
// the section ids still deep links: /app/help#<id> and every in-page #link open that section.
const HelpFoldContext = createContext({ openId: null, toggle: () => {}, matches: null });

function sectionFromHash(hash) {
  try {
    return hash ? decodeURIComponent(hash.slice(1)) : '';
  } catch {
    return '';
  }
}

export default function HelpTab() {
  const goBack = useGoBack();
  const { hash } = useLocation();
  const [openId, setOpenId] = useState(() => sectionFromHash(hash) || null);
  // A router navigation to another section while already on Help (a Link to /app/help#trends)
  // changes only `hash`, with no hashchange: open that section too, not just scroll to its heading
  // (Duet loop 5, round 1). Adjusted during render, so the body is drawn before the scroll below.
  const [openedForHash, setOpenedForHash] = useState(hash);
  if (hash !== openedForHash) {
    setOpenedForHash(hash);
    const section = sectionFromHash(hash);
    if (SECTIONS.some((s) => s.id === section)) setOpenId(section);
  }
  const [query, setQuery] = useState('');
  // The ids of the sections that answer the search, best first, or null while there is no search.
  const [matches, setMatches] = useState(null);
  const bodyRef = useRef(null);
  const searchRef = useRef(null);

  const toggle = useCallback((id) => {
    setOpenId((current) => (current === id ? null : id));
    // Closing the section above moves this one up; bring its heading back on screen if it went.
    requestAnimationFrame(() => {
      const el = document.getElementById(id);
      if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView?.();
    });
  }, []);

  // Every word on its own, in any order, and the chapter that is about it first (helpSearch.js). The words are marked,
  // and once the typing stops the page goes to the line, under the search box, which stays in sight.
  useEffect(() => {
    const result = bodyRef.current ? searchHelp(bodyRef.current, query) : null;
    setMatches(result?.ids ?? null);
    markWords(bodyRef.current, result);
    if (!result?.first) return undefined;
    const go = setTimeout(() => result.first.scrollIntoView?.(), GO_AFTER_MS);
    return () => clearTimeout(go);
  }, [query]);
  useEffect(() => () => markWords(null, null), []);

  // The box is held at the top of the screen only while there is a search. Once the page stands without one, however the
  // search ended (the ×, or the last letter erased), it is brought back, or the next word is typed out of sight.
  const searching = matches !== null;
  const wasSearching = useRef(false);
  useEffect(() => {
    if (wasSearching.current && !searching) searchRef.current?.scrollIntoView?.({ block: 'center' });
    wasSearching.current = searching;
  }, [searching]);

  // An in-page link (the contents, a "see Plans" jump) changes only the hash: open that section,
  // then let the browser's own jump land on it.
  useEffect(() => {
    function onHashChange() {
      const id = sectionFromHash(window.location.hash);
      if (!id || !SECTIONS.some((s) => s.id === id)) return;
      setOpenId(id);
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
    }
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // The same link a second time changes no hash, so nothing above hears it and its section stayed shut.
  const openLinkedSection = useCallback((event) => {
    const link = event.target.closest?.('a[href*="#"]');
    if (!link || link.hash !== window.location.hash) return;
    const id = sectionFromHash(link.hash);
    if (!SECTIONS.some((s) => s.id === id)) return;
    setOpenId(id);
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView?.());
  }, []);
  const { startTour } = useUI();
  const auth = useAuth();
  // "Family" on a household, "Group" on Pro: the name the Routines tab shows (Duet, Dec 17).
  const groupWord = capitalize(accountVocab(auth?.account?.vocab).group);
  const appStoreUrl = auth.client?.appStoreUrl || null;
  // Sign in with Apple / Google is described only where it is actually offered: this environment's
  // config.json names the providers (lib/native/socialSignIn.js). Production carries none until
  // launch, so its handbook says exactly what it always did. Words branching on configuration, not
  // on platform -- the same shape as appStoreUrl above. The e2e test provider is never named.
  const signInProviders = availableSignInProviders().filter((p) => p !== 'test');
  const signInNames = signInProviders.map((p) => (p === 'apple' ? 'Apple' : 'Google')).join(' or ');

  // ARRIVING at /app/help#plan has to land on that section. Nothing else makes it happen, and the
  // section ids are advertised as deep links right above -- so "How Free and Plus differ"
  // (HistoryWindowModal) navigated to the handbook and left the reader at the top of a very long
  // page, twelve thousand pixels above the answer. Measured: scrollY stayed 0 with the target
  // heading at y=12447.
  //
  // Neither entry path can scroll on its own, for different reasons:
  //   full load / reload / bookmark -- the browser looks for #plan before React has rendered it,
  //     finds nothing, and does not retry.
  //   client-side <Link> -- React Router changes the URL and never scrolls at all.
  // Both are a mount of this component, which is why one mount-time effect covers both.
  //
  // This does NOT replace the native jump for the in-page <a href="#plan"> links: those already
  // work (verified -- scrollY 0 -> 12283), and a hash-only anchor click fires `hashchange` rather
  // than `popstate`, so `useLocation` may not even re-run for them. Running twice would be
  // harmless anyway; scrolling to the same element is idempotent.
  //
  // scrollIntoView() honours the `scroll-margin-top: var(--sticky-chrome-clearance)` on
  // .help-section, so the heading clears the sticky chrome exactly as a native jump does -- don't
  // reach for scrollTo(), which would have to re-derive that offset and could then disagree with
  // the CSS.
  //
  // ⚠️ A malformed escape (/app/help#%E0, a hand-typed or truncated link) names no section and must
  // not throw: it took the handbook to the error screen. It opens at the top instead, like any
  // link to a section that doesn't exist (searchRoute.js#exerciseIdFromPath, the same shape).
  useEffect(() => {
    let id = '';
    try {
      id = hash ? decodeURIComponent(hash.slice(1)) : '';
    } catch {
      return;
    }
    if (!id) return;
    const target = document.getElementById(id);
    // Guarded like the app's other scrolls: jsdom has no scrollIntoView, and this runs a frame
    // later, after a test's own stub may be gone.
    if (target) requestAnimationFrame(() => target.scrollIntoView?.());
  }, [hash]);

  return (
    <HelpFoldContext.Provider value={{ openId, toggle, matches }}>
    <div className={matches ? 'help help--searching' : 'help'} ref={bodyRef} onClick={openLinkedSection}>
      <PageTopbar onBack={goBack} title="Huddle Handbook" />
      <title>Huddle Handbook · Huddle</title>
      <p className="help-standfirst">
        Everything worth knowing about tracking your household&rsquo;s workouts. That includes the
        handful of things that look obvious and aren&rsquo;t.
      </p>

      <div className="help-orient">
        <Orient label="One household" text="Everyone’s under one account. Personal logins are optional on Plus and Pro." />
        <Orient label="Separate logs" text="Everyone is a profile you tap. Nobody's numbers mix." />
        <Orient label="Just start logging" text="Logging a set starts the workout for you." />
        <Orient label="Signal optional" text="Logging works with no internet and syncs later." />
      </div>

      {/* Replays the same eight-step tour a brand-new account sees on its first login (see
          components/onboarding/). Not inside a <Section> -- section ids are API
          (/app/help#<id> deep links), pinned as a literal in HelpTab.test.jsx, and this button
          isn't one of them. The tour's own arrange-effect navigates to /app/log for step 1; its
          snapshot is what returns here on finish or skip. */}
      <div style={{ marginBottom: 'var(--space-6)' }}>
        <Button onClick={startTour} variant="secondary" fullWidth>
          Take the tour
        </Button>
      </div>

      {/* Search (N18): the sections that answer it stay, opened; the rest step aside. */}
      <div className="help-search" ref={searchRef}>
        <SearchInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onClear={() => setQuery('')}
          placeholder="Search the handbook"
          aria-label="Search the handbook"
        />
        {matches && (
          <p className="help-search-count" role="status">
            {matches.length === 0
              ? 'Nothing in the handbook mentions that.'
              : `${matches.length} ${matches.length === 1 ? 'section mentions' : 'sections mention'} it.`}
          </p>
        )}
      </div>

      {!matches && <Contents />}

      <Section id="setup" title="Setting up your household">
        <p className="help-lede">
          Huddle is built around one household on one screen. You create one account; everyone who
          trains with you becomes a profile on it.
        </p>
        <ol className="help-steps">
          <li>
            The first time you open Huddle, tap <T>Continue with email</T> (or <T>Sign up</T> on the
            Sign in screen). Enter your name, your email and a password of at least 8 characters,
            then tap <T>Create account</T>
          </li>
          <li>Check your email for a six-digit code and enter it on the confirmation screen.</li>
          <li>Add the people you train with, and start logging.</li>
        </ol>
        {signInNames && (
          <p>
            Or tap <T>Continue with {signInNames}</T> on the first screen, or on Sign up or Sign
            in, instead. There is no password to choose and no code to type: Huddle asks your name
            and creates your account. If you already have a Huddle login with that email, sign in with your password
            first and connect {signInNames} from <T>Profile</T>. Huddle never joins two logins just
            because their emails match. Use the same way in each time: a different one is a
            different login, with its own household. Under the button this device used last,
            Huddle says <T>You last signed in with …</T>, and before a sign-in creates a new
            account it asks <T>Already have an account?</T> so you can go back and use the other
            way.
          </p>
        )}
        <p>
          That&rsquo;s the whole setup. There is nothing to configure before your first set. Units,
          rest timers and routines all have working defaults, and can wait until you want them.
        </p>
        <p>
          Huddle calls the household after you, such as &ldquo;Alex&rsquo;s Household&rdquo;. To call
          it something else, the account owner taps <T>Change</T> beside its name on{' '}
          <T>Profile</T>. That needs a connection.
        </p>

        {/* The one place the handbook's WORDS depend on where it is being read: it describes how
            to get Huddle onto a phone, and inside the App Store app that is already done. A copy
            branch only -- behaviour never branches on platform outside lib/native
            (.claude/rules/native-apps.md).

            The web copy offers the App Store listing only when there is one to give: the link is
            /me's `client.appStoreUrl` (NATIVE_APP_STORE_URL), the same value the update banner
            and "Rate Huddle" read, kept in the auth snapshot so it is there offline too. Unset,
            the page says only what is true everywhere: Add to Home Screen. Decided by data, not
            by connectivity. */}
        {isNativeApp() ? (
          <>
            <h3 className="help-h3">You&rsquo;re using the Huddle app</h3>
            <p>
              It&rsquo;s already on your home screen, and it keeps working when there&rsquo;s no
              signal. Updates arrive through the App Store. Everything you log here is the same
              Huddle you&rsquo;d see at <strong>app.huddle.fitness</strong>, so you can switch
              between the app and a browser whenever you like.
            </p>
          </>
        ) : (
          <>
            <h3 className="help-h3">Put it on your phone</h3>
            {appStoreUrl ? (
              <p>
                On an iPhone or iPad, get{' '}
                <a {...externalLinkProps(appStoreUrl)}>Huddle from the App Store</a>. It keeps
                working when there&rsquo;s no signal, and it can tell you when your rest is up even
                with the phone locked.
              </p>
            ) : null}
            <p>
              {appStoreUrl ? 'On any other phone or tablet, open ' : 'Open '}
              <strong>app.huddle.fitness</strong> in your browser and from your browser's settings,
              tap <T>Add to Home Screen</T>. It then opens full-screen like any other app.
              Importantly, it keeps working when there&rsquo;s no signal.
            </p>
          </>
        )}
        {/* App-only copy: a web page has no widgets. */}
        {isNativeApp() ? (
          <>
            <h3 className="help-h3">Widgets</h3>
            <p>
              Touch and hold your Home Screen, tap <T>Edit</T>, then <T>Add Widget</T>, and search for Huddle.{' '}
              <T>This week</T> shows the days you trained and your weeks in a row, and the wider one adds your PRs,
              your sets and the last 12 weeks. <T>Start a routine</T> opens your routines. Both fit on your Lock
              Screen too, beside <T>Open Huddle</T>, and with iOS 18 or later you can add <T>Start a routine</T>{' '}
              and <T>Open Huddle</T> to Control Center.
            </p>
            <p>
              On a phone you share, touch and hold <T>This week</T> and tap <T>Edit Widget</T> to pick whose week it
              shows. That one needs iOS 17 or later. It catches up whenever Huddle is open, so a workout from
              another device appears after you open Huddle here. It never shows a weight, and on the Lock Screen it
              shows only counts.
            </p>
          </>
        ) : null}
      </Section>

      <Section id="people" title="Adding and switching people">
        <p className="help-lede">
          Your kids don&rsquo;t need their own logins. Everyone is a profile you tap, and each
          profile&rsquo;s data is completely separate from everyone else&rsquo;s.
        </p>
        <p>
          <strong>To add someone:</strong> tap <T>+ Add person</T> in the bar across the top, or go
          to account menu &rarr; <T>Profile</T> &rarr; <T>People</T> &rarr; <T>Add a person</T>.{' '}
          <ChipWait />
        </p>
        <p>
          <strong>To switch:</strong> tap their name in that bar. It stays at the top of the screen
          while you scroll: always on a phone, and on a bigger screen once there are two or more of you.
        </p>

        <p>
          <strong>Everyone has a color,</strong> shown on their pill, in routines and on the finish
          screen. Change it from <T>Profile</T> &rarr; <T>People</T>: tap their name, then a color.
          Someone with their own sign-in changes theirs in <T>Profile</T>, under <T>You</T>.{' '}
          <ChipWait />
        </p>

        <h3 className="help-h3">What the dots and rings mean</h3>
        <HelpTable
          head={["On a person's name", 'Means']}
          rows={[
            ['Green dot', 'They have a workout in progress right now.'],
            ['Ring around the name', "Their rest timer is still running. They aren't ready yet."],
            ['Filled ring', "Their rest is up. They're ready to go."],
          ]}
        />
        <p>
          This is the point of the whole design: when three of you are trading off a bar, you can see
          who&rsquo;s ready without asking.
        </p>

        <h3 className="help-h3">Doing the same exercise</h3>
        <p>
          Hand the phone to someone who hasn&rsquo;t opened an exercise yet, and their <T>Log</T> page starts with{' '}
          <T>Working out now</T>: what everyone else on this phone has open. Tap <T>Join in</T> to open their own
          screen for it. No weights or reps are copied. Someone comes off the list when their workout ends, or an
          hour after they were last on screen.
        </p>

        <Note title="Everyone keeps their own place">
          <p>
            Switching to your son and back doesn&rsquo;t disturb anything of yours. Each person keeps
            their own open tab, their own exercise screen, their own half-typed weight and reps and
            their own running rest timer. Timers keep counting in the background while someone else is on
            screen.
          </p>
        </Note>
      </Section>

      <Section id="logging" title="Logging a set">
        <p className="help-lede">
          Two taps: pick the exercise, tap the big button. Everything else on the screen exists to
          save you a decision.
        </p>

        <h3 className="help-h3">Finding the exercise</h3>
        <p>The <T>Log</T> tab opens on your own short list, not the full library:</p>
        <ul>
          <li>
            <strong>Favorites:</strong> the ones you starred, A to Z. Putting an exercise in a routine
            doesn&rsquo;t star it. The last tile, <T>New exercise</T>, makes one of your own.
          </li>
          <li><strong>Previously Logged:</strong> everything else you&rsquo;ve actually done.</li>
        </ul>
        <p>
          Above them, <T>Start a routine</T> shows your first four routines in a row you swipe
          sideways, or move with the arrows if you use a mouse. With more than five, the row ends on a card such
          as <T>All 12 routines</T>, which names the next few and opens the <T>Routines</T> tab. So does{' '}
          <T>View all</T> beside the heading.
        </p>
        <p>
          While you have no routine yet, the top of the page suggests workouts instead. From the day
          after your last workout, the first card is that workout: tap it to look it over, then{' '}
          <T>Start</T> saves it to your routines and begins it (saving needs a connection), or{' '}
          <T>Edit</T> to change it first. After it come Huddle&rsquo;s ready-made workouts and a program of a
          few weeks, when there are some; they&rsquo;re also under <T>Explore</T> on the <T>Routines</T> tab. Tap one to
          look it over, then <T>Start</T>. The &times; puts the suggestions away.
        </p>
        <p>
          Before you&rsquo;ve starred or logged anything, the page also offers a
          few common exercises, each with its picture. Tap one to open it. Logging a set is what puts it
          on your list. The ideas stay below your own, under <T>Try one of these</T>, until you have five.
        </p>
        <p>
          The search box reaches the full library. Tapping it opens search full screen, listing every
          exercise A to Z before you type anything, so you can browse. Typing narrows the list, and
          search is forgiving about word order, so &ldquo;barbell squat&rdquo; finds{' '}
          <strong>Barbell Back Squat</strong>. You don&rsquo;t have to guess the exact name. <strong>Cancel</strong> takes you back to your list,
          and the next search starts fresh. Worth knowing: in a browser, Back from an exercise you
          opened from the results brings that search back just as you left it, so you can try the next one.
        </p>
        <p>
          It knows other names too: &ldquo;OHP&rdquo; or &ldquo;military press&rdquo; finds{' '}
          <strong>Barbell Overhead Press</strong>, and &ldquo;RDL&rdquo; finds{' '}
          <strong>Romanian Deadlift</strong>. Plurals, hyphens and gym shorthand are fine:
          &ldquo;pullups&rdquo; finds <strong>Pull-up</strong>, and &ldquo;db row&rdquo; finds{' '}
          <strong>Dumbbell Row</strong>. Type a muscle, such as &ldquo;hamstrings&rdquo;, and you
          get the exercises that mainly work it, after any whose name matches. A result found that way
          says so underneath.
        </p>
        <p>
          Both lists stay alphabetical, and they always will &mdash; so an exercise sits in the same
          place every time you come looking for it. Once a list outgrows the screen it shows the
          first few rows with a <T>Show all</T> link underneath; tap it to see the rest, and{' '}
          <T>Collapse</T> to fold it back. Worth knowing: a wide screen fits more per row, so an
          iPad shows more of the list than a phone before the link appears.
        </p>

        <h3 className="help-h3">Logging</h3>
        <p>
          Open an exercise and you get two steppers, weight and reps, and one big{' '}
          <T>Log set for&hellip;</T> button with the active person&rsquo;s name on it. The steppers
          fill in from what you did last time, so a repeat set really is one tap. A timed routine keeps its own
          weights, so its sets are passed over when you have others. Press and hold{' '}
          <T>&minus;</T> or <T>+</T> to run through numbers quickly instead of tapping one at a
          time; how big each tap or hold-step is can be set per person in{' '}
          <T>App settings</T> &rarr; <T>Plus and minus buttons</T>.
        </p>
        <p>
          Each number is labelled once, under it (<T>lb</T> or <T>kg</T>, <T>reps</T>). Above them sits
          one card, once you have logged the exercise: <strong>Last time</strong> on the left, with that workout&rsquo;s
          sets, your <strong>best</strong> for this exercise on the right, and any note you left along the bottom.
          Many sets end in <T>+5 more</T> and a long note in <T>More</T>: tap either to see it all. When your
          biggest-volume workout of the exercise was an earlier one, swipe the <strong>Last time</strong> side (or
          tap the dots in its corner) to see that workout&rsquo;s sets, date and total; the numbers in
          the steppers still come from last time. Below,{' '}
          <T>This workout</T> lists what you&rsquo;ve logged so far, newest at the top, with edit and
          delete on every row.
        </p>

        <h3 className="help-h3">Warm-up sets</h3>
        <p>
          Log a warm-up like any other set, then tap its number under <T>This workout</T>. It turns into
          a <strong>W</strong>, and the sets after it count from 1. Tap the W to turn it back into a set. You can do it
          at any time, with no signal too, and in a past workout from <Jump to="history">History</Jump>.
        </p>
        <p>
          In a routine&rsquo;s <T>Warm-up</T>, there is nothing to tap: every set you save there is a warm-up already,
          and the next time you do it, it starts from the last one. Tap the W if one should count.
        </p>
        <p>
          A warm-up stays in your workout and your History, and its time and the day still count. It is
          left out of everything that measures you: records, est. 1RM, volume, set and rep totals, Trends, the muscle
          map, a routine&rsquo;s targets, and the numbers the steppers fill in next time. If a warm-up
          set off a &ldquo;New PR!&rdquo;, marking it takes that record back.
        </p>

        <h3 className="help-h3">Runs, rides and rowing</h3>
        <p>
          Running, walking, cycling, the elliptical, the rower and the ski machine take a{' '}
          <strong>distance</strong> beside the time, and Huddle works out your pace as you enter them:
          per mile or kilometer when you run or walk, your speed on a bike or elliptical, and per 500
          meters on a rower. The distance is optional. Leave it empty and the set is just a time.
        </p>
        <p>
          Miles or kilometers is up to you, one exercise at a time: <T>Customize</T> &rarr;{' '}
          <T>Distance in</T>. Huddle keeps using whichever you logged last. Running in a weighted vest?
          Turn on <T>Vest or backpack</T> in the same place for a weight box. To add a distance to an
          old run, use <T>Edit</T> on its set.
        </p>

        <h3 className="help-h3">The first time you do an exercise</h3>
        <p>
          With nothing to fill in from yet, the weight box depends on the kind of exercise:
        </p>
        <ul>
          <li>
            <strong>Weight &amp; reps</strong> (a barbell, dumbbells, a machine): the box starts empty
            and highlighted, and the button reads <T>Enter a weight</T> until you put a number in. With a
            barbell, count the bar too. With dumbbells, it is the weight of one dumbbell, not the pair.
            If you did it with nothing in your hands, enter <T>0</T>.
          </li>
          <li>
            <strong>Bodyweight</strong> (pull-ups, push-ups, dips) and anything measured in{' '}
            <strong>time</strong>: there is no weight box at all, so the first set is one tap.
            Wearing a vest or a belt? Tap <T>+ Add weight</T> for a box labelled{' '}
            <T>lb added</T> (or kg). It stays once you have used it, and whenever last time had
            added weight.
          </li>
          <li>
            <strong>Runs, rides and rowing</strong>: the button reads <T>Enter a time</T> until there
            is one, from the timer or the wheel.
          </li>
        </ul>
        <p>After that first set, the numbers fill in from last time as usual.</p>

        <Note title="A weight of 0 means bodyweight">
          <p>
            It isn&rsquo;t a blank you forgot to fill in. Pull-ups, push-ups and dips are logged at 0,
            and Huddle treats that as a real value: those sets read <strong>BW</strong>, as in BW ×
            10. Those exercises get ranked by reps rather than by weight everywhere it matters.
          </p>
        </Note>

        <h3 className="help-h3">Starting and ending a workout</h3>
        <p>
          There is no &ldquo;start workout&rdquo; button. Logging your first set starts the workout,
          and a bar appears at the bottom of the screen. It shows the exercise you logged last, how many sets of it
          you&rsquo;ve done, when you began, and your rest timer. Tap it on any tab to go back to that exercise.
          During a routine it shows the routine instead (see <Jump to="routines">Routines</Jump>).
        </p>
        <p>
          When you&rsquo;re done, tap <T>End workout</T> in that bar (just <T>End</T> on a phone). Huddle shows what the
          workout came to and asks whether to end it; tap <T>End workout</T> again to finish, or{' '}
          <T>Cancel</T> to keep going. Logging another set any time afterwards simply starts a new
          one. To do the same workout again another day, tap <T>End and save as a routine</T> (see{' '}
          <Jump to="routines">Routines</Jump>).
        </p>

        <Note title="If you forget to end it">
          <p>
            A workout closes itself once eight hours have passed with nothing logged. You won&rsquo;t
            come back tomorrow to find yesterday&rsquo;s workout still open and quietly swallowing
            today&rsquo;s first set. It ends at your last set, and if you tapped <T>End workout</T>{' '}
            long after you finished, you can correct when it ended from History (see{' '}
            <a href="#history">Fixing an old workout</a>).
          </p>
        </Note>

        <h3 className="help-h3">Fixing a mistake</h3>
        <p>
          Every row under <T>This workout</T> has edit and delete controls. Corrections flow everywhere
          automatically. Personal records are recomputed from your actual sets, so fixing a
          fat-fingered 225 that should have been 125 also fixes the record it wrongly set.
        </p>
        <p>To fix something from an earlier day, see <Jump to="history">History</Jump>.</p>
      </Section>

      <Section id="rest" title="The rest timer">
        <p className="help-lede">
          It starts on its own when you log a set, and it counts up rather than down.
        </p>
        <p>
          The bar at the bottom fills toward a <strong>{DEFAULT_REST_TARGET_SECONDS}-second target</strong>.
          When it&rsquo;s full, you&rsquo;re ready. Counting up rather than down is deliberate: a full
          bar is a stable &ldquo;go now&rdquo; that holds, and if you sit for four minutes the timer
          says so instead of vanishing at zero. Anything past the target is shown in gray, as in <T>1:52 · 0:22 over</T>.
        </p>
        <ul>
          <li>Every person has their own timer, running independently in the background.</li>
          <li>It stops climbing at {restCeilingMinutes} minutes, long past any real rest interval.</li>
          <li>Ending the workout clears that person&rsquo;s timer.</li>
          {/* App-only copy: these two are phone features the browser can't do (see the install
              section's comment for why words, and only words, may branch on platform). */}
          {isNativeApp() ? (
            <li>
              In the Huddle app, your phone tells you when the bar fills, even if it&rsquo;s locked or
              you&rsquo;ve switched apps. The screen also stays on while you&rsquo;re mid-workout.
            </li>
          ) : null}
        </ul>
        <p>
          <strong>To turn it off:</strong> account menu &rarr; <T>App settings</T> &rarr;{' '}
          <T>Rest timer</T>. Every person on the account gets their own switch, all on one screen.{' '}
          <ChipWait />
        </p>

        <Note title="Turning it off doesn't stop the recording">
          <p>
            Huddle records how long you rested before each set whether or not you&rsquo;re watching a
            timer. The switch only controls whether it&rsquo;s shown.
          </p>
        </Note>
      </Section>

      <Section id="time" title="Reps or time">
        <p className="help-lede">
          Some exercises are counted; some are held. The screen tells you which, and that&rsquo;s the
          entire idea you have to learn.
        </p>
        <p>
          Planks, wall sits, carries, runs, rides and stretches are measured in <strong>time</strong>. Burpees,
          mountain climbers and air squats are measured in <strong>reps</strong>. The rule behind the
          library: things you count are reps, things you keep going are time.
        </p>
        <p>
          On a timed exercise the second stepper reads <T>Time</T> instead of <T>Reps</T> and shows
          minutes and seconds. The layout, the one big button and the set list are exactly the same.
        </p>

        <h3 className="help-h3">Two ways to fill in the time</h3>
        <ul>
          <li>
            <strong>Hold to the target and tap <T>Log set</T>.</strong> The field prefills with your
            last hold, so beating it is one tap.
          </li>
          <li>
            <strong>Use the built-in timer.</strong> Tap <T>Start timer</T>, hold, then <T>Stop</T>.
            Stopping writes the elapsed seconds into the field. It does not log the set. Tap{' '}
            <T>Log set</T> when you&rsquo;re ready.
          </li>
        </ul>
        <p>
          Tapping the time itself opens a minute/second wheel rather than a keyboard, because a
          keyboard has no colon on it. The timer reads the actual clock, so it stays honest even if
          your screen locks mid-plank.
        </p>

        <Note title="Time is ranked on seconds alone">
          <p>
            A 60-second plank ties another 60-second plank whether or not you wore a weight vest; the
            vest only decides which of the two the board names. Added load is kept as a <strong>separate</strong> record, called &ldquo;heaviest load
            held.&rdquo; Put vest weight in the ordinary Weight field; there&rsquo;s no extra
            box for it.
          </p>
        </Note>
      </Section>

      <Section id="own" title="Adding your own exercise">
        <p className="help-lede">
          The library won&rsquo;t have your gym&rsquo;s odd machine, and it doesn&rsquo;t need to.{' '}
          <ChipGo />
        </p>
        <ol className="help-steps">
          <li>
            On the <T>Log</T> tab, tap <T>+ Add your own exercise</T> at the bottom of the picker, or
            at the bottom of a search, where whatever you typed arrives prefilled.
          </li>
          <li>
            Choose what it&rsquo;s measured in: <strong>Weight &amp; reps</strong> (the usual, for
            anything you load), <strong>Bodyweight</strong> (reps with nothing in your hands, weight
            added only if you wear some) or <strong>Time</strong> (a hold). Time decides what the
            second stepper means for good; you can switch between the other two later in{' '}
            <T>Customize</T>.
          </li>
          <li>
            Check its <T>Picture</T>. Huddle fills in the closest drawing from its library as you type
            the name. Tap the row to choose another one, or a simple icon such as a dumbbell or the
            exercise&rsquo;s initials.
          </li>
          <li>Save. You land straight on the new exercise&rsquo;s screen, ready to log.</li>
        </ol>
        <p>
          Your exercises belong to your household and appear alongside the built-in ones for everyone
          on the account.
        </p>
        <p>
          You can add or change the picture any time: open the exercise, tap its picture, then tap
          the larger one, with the pencil on its corner. That needs a connection, and only whoever added
          the exercise or the account owner can do it. Everyone in the household sees the new picture.
          Built-in exercises keep their own drawing.
        </p>
        <p>
          It can have a <strong>how-to video</strong> too, from YouTube. In the same place, tap{' '}
          <T>Add a how-to video</T>, paste the link, play it there to check it, then <T>Save</T>. Public and
          unlisted videos work, and a link with a start time starts there. The account owner or a trusted member (on
          Pro, you or an assistant) can add, change or remove it, and everyone who has the exercise sees it under{' '}
          <T>How-to</T>. If the video is taken off YouTube, <T>How-to</T> goes away, and the exercise says so
          there. That needs a connection as well.
        </p>

        <Note title="You can't accidentally end up with two of the same thing">
          <p>
            If an exercise by that name already exists, yours or a built-in one, Huddle
            tells you <strong>before</strong> you commit, then opens the one you already have instead
            of creating a duplicate.
          </p>
          <p>
            The exception is a genuine pair: if you already have a rep-measured Glute Bridge and you
            add a time-measured one, that&rsquo;s a different movement, so it&rsquo;s created as its
            own exercise with a distinguishing name.
          </p>
        </Note>
      </Section>

      <Section id="routines" title="Routines">
        <p className="help-lede">
          A routine is a saved running order of exercises. It&rsquo;s the list, in sequence, so
          you&rsquo;re not hunting through the picker between sets.
        </p>
        <p>
          It answers &ldquo;what&rsquo;s next?&rdquo; while your hands are chalky and your phone is on
          the floor. You can add targets, a number of sets with a weight and reps, but you don&rsquo;t have
          to, and it never holds you to them. What you actually lift is whatever you log.
        </p>

        <h3 className="help-h3">Building one</h3>
        <p>
          <T>Routines</T> tab &rarr; <T>+</T>. Name it (Push Day, Legs, Warm-up), then tap{' '}
          <T>Add exercises</T>. Search, or browse <T>Favorites</T>, <T>Recent</T>, a muscle group or a
          kind of equipment; tick the exercises you want in the order you&rsquo;ll do them, and tap{' '}
          <T>Add</T>. Drag a step&rsquo;s handle to move it, and tap its arrow to see the muscles it
          works. An exercise can appear more than once; each position is its own step, so a routine
          that opens and closes with the same movement works fine. To change one, open its{' '}
          <T>&#8943;</T> menu (or its page) and tap <T>Edit</T>.
        </p>
        <p>
          Or start from a workout you&rsquo;ve done. When you end one that didn&rsquo;t use a routine, tap{' '}
          <T>End and save as a routine</T>. For an older one, open <T>History</T>, tap its <T>&#8943;</T>, then{' '}
          <T>Save as a routine</T>. A new routine opens with the exercises in the order you did them and how
          many sets of each, warm-ups not counted. As you do it, Log fills in what you lifted last time. Turn
          on <T>Timed</T> and the weights from that workout come along as your targets. Change anything you
          like, then tap <T>Save</T>.
        </p>
        <p>
          Saving needs a connection, but nothing is lost without one. What you&rsquo;ve built stays
          on this device, even through a reload, and the <T>Routines</T> tab shows it under{' '}
          <strong>Unsaved changes</strong> until you <T>Continue</T> and save it, or tap{' '}
          <T>Discard</T>. Leaving the page with changes asks before throwing them away. <ChipWait />
        </p>

        <h3 className="help-h3">What kind of workout it is</h3>
        <p>
          The line above a routine&rsquo;s name says what kind of workout it is, such as <strong>Full
          body</strong>, <strong>Upper push</strong> or <strong>HIIT</strong>. Huddle suggests one from the
          exercises and the timing, and it keeps up as you change them. To choose for yourself, tap{' '}
          <T>More options</T> under the exercises in the builder, then <T>Tags</T>: turn any workout type on or
          off, or add tags of your own, such as Hotel or Travel. A routine can have several. They&rsquo;re the same tags you use on
          exercises, and search on the <T>Routines</T> tab finds a routine by any of them. A shared link
          shows the workout type tags, never your own. <ChipWait />
        </p>

        <h3 className="help-h3">Warm-up and cool-down</h3>
        <p>
          A routine can start with a warm-up and end with a cool-down, timed or self-paced. You do each once, before
          or after the workout. In the builder, tap <T>Add exercises</T> and choose <T>Warm-up</T> or{' '}
          <T>Cool-down</T> at the top, or tap <T>More options</T> under the exercises. Drag an exercise past a heading
          to move it. What you log in the warm-up is saved as warm-up sets, so it isn&rsquo;t counted in your records,
          totals or Trends.
        </p>

        <h3 className="help-h3">Targets</h3>
        <p>
          Sets, weight and reps are optional in a routine. Without them, the Log page fills in the weight and reps from
          last time. To aim for something, open an exercise in the builder and fill in{' '}
          <T>Your targets</T>: how many sets, and a weight, reps or both; a hold takes just sets. Turn on{' '}
          <T>Rep range</T> to aim for 6 to 8 instead of one number, or{' '}
          <T>Different weight and reps each set</T> to give each set its own line. <T>Clear targets</T>{' '}
          takes them off again.
        </p>
        <p>
          When you do the routine, each set starts at its target. Leave the weight or reps blank and that
          number comes from last time. An extra set starts where your last target was. Change a number and it
          stays changed until you log it. The first card above the numbers shows the <strong>Target</strong>; swipe it for{' '}
          <T>Last time</T>. Each exercise&rsquo;s picture shows its sets, <T>&times;3</T>, then{' '}
          <T>1/3</T>, then a check once they are all in. <T>Next</T> always works, however many you&rsquo;ve
          done.
        </p>
        <p>
          Hit every set of a target of a weight and reps, and next time the card says so and offers a little
          more, such as <T>Try 162.5 lb</T>. Tap it and that becomes your target, with <T>Undo</T> beside it
          until you log a set. Leave it and nothing changes. The step is the one you chose in{' '}
          <T>App settings</T> &rarr; <T>Plus and minus buttons</T>; when that is a lot for a light weight, it offers one
          more rep. With a range of reps, it waits until every set reaches the top of it. It never suggests
          going down, and says nothing after four weeks away. To turn it off, go to <T>App settings</T> &rarr; <T>Suggested weights</T>. A trainer decides it for their clients, and
          it starts off for them.
        </p>
        <p>
          A <T>Step note</T> on an exercise, such as &ldquo;Slow on the way down&rdquo;, shows on the Log page
          when you get to it, and everyone doing the routine sees it.
        </p>
        <p>
          The sets and reps you plan are part of the routine. Anyone else doing it, on a family routine or a
          copy they added from your link, sees them as their Target until they set reps of their own. Log still
          starts at what they did last time, or at the planned reps the first time. Weights are never shared.
        </p>
        <p>
          Targets you set belong to you alone. Someone else in the same routine sets their own, from its{' '}
          <T>&#8943;</T> menu, and never sees yours. <ChipWait />
        </p>

        <h3 className="help-h3">Step notes</h3>
        <p>
          A step note is a cue for one exercise in one routine, such as &ldquo;Slow on the way down&rdquo;. In the
          builder, open the exercise and tap <T>Add</T> beside <T>Step note</T>. Everyone who does the routine sees
          it at that exercise, in a timed routine and a self-paced one, and it goes along when you share a link.
          To remind only yourself, use the exercise&rsquo;s own note instead.
        </p>

        <h3 className="help-h3">How to do a superset</h3>
        <p>
          A superset is two exercises back to back, then a rest. A circuit is the same with three or more, and Huddle
          names yours by how many it has. In the
          builder, tap <T>More options</T> and <T>Superset/circuit</T>. That puts an empty one in the workout: tap
          its <T>Add exercises</T>, or drag in exercises you already have. If dragging is awkward, open the exercise and
          tap <T>Superset/circuit</T> to say where it goes. The number at the top of the
          group is how many times you go around it, so three rounds is three sets of each. Tap the group&rsquo;s
          name to <T>Ungroup</T> it, or to give it a name of your own with the pencil beside its title.
        </p>
        <p>
          When you do the routine, a line under the pictures joins those exercises and says how many rounds,
          such as <strong>&times;3</strong>. Log a set, then tap <T>Next</T>: it goes to the next exercise in the
          group, and from the last one back to the first, until every round is done. Huddle never moves you on by
          itself, and you can tap any picture to go out of order. Your rest timer starts after the last exercise of
          the round. To leave early, tap <T>Next</T> all the way around without logging.
        </p>
        <p>
          To have Huddle time it for you, turn on <T>Timed</T> instead. See <strong>Timed routines</strong> below.
          Either way every set counts as usual, for records, volume and Trends.
        </p>

        <h3 className="help-h3">Replacing an exercise</h3>
        <p>
          To put a different exercise in a routine for good, open the old one in the builder and tap{' '}
          <T>Replace</T>. The new one takes its place, in the same superset or circuit, with the same time, rest, note and
          alternatives. Your sets and reps stay, but not the weight, and between a hold and reps only the sets
          stay. In a Family routine, everyone else sets their own targets again. To change it for one day only,
          use <T>Swap</T> while you do the routine, below.
        </p>

        <h3 className="help-h3">Alternatives</h3>
        <p>
          An exercise in a routine can have alternatives, for anyone who can&rsquo;t or would rather not do
          the usual one. In the builder, open the exercise and tap <T>Add</T> beside <T>Alternatives</T>. Each
          can have its own note, such as &ldquo;No bar needed&rdquo;.
        </p>
        <p>
          On the routine&rsquo;s page, tap an exercise that has alternatives to choose{' '}
          <strong>Which one will you do?</strong> Your choice is yours alone, and it is used every time until
          you change it. Each exercise keeps its own weight and reps. Until you set some, the sets and reps you
          planned carry over, but never the weight.
        </p>
        <p>
          To change one partway through a self-paced routine, tap <T>Swap</T> beside the exercise. Pick an
          alternative, or <T>Something else</T> for any other exercise. It&rsquo;s for today only, unless you
          turn on <T>Keep for next time</T>. Sets you&rsquo;ve already logged stay as they are.
        </p>
        <p>
          If an alternative is taken off a routine, whoever does it keeps doing it. A shared link shows the
          alternatives and their notes, but never who does which. Choosing and swapping work offline. <ChipGo />
        </p>

        <h3 className="help-h3">A routine&rsquo;s own page</h3>
        <p>
          Each routine is a card: what kind of workout it is, its name, a picture of each exercise in the
          order you&rsquo;ll do them, its size (&ldquo;6 exercises &middot; Self-paced&rdquo;, or
          &ldquo;About 24 min &middot; Timed&rdquo;), and when you last did it. <T>Start</T> starts it right there. Tap
          anywhere else on the card to open its page, which lists every step (on a timed routine, by
          warm-up, workout and cool-down, with each step&rsquo;s time and rests), with your targets, and has <T>Start</T> and{' '}
          <T>Edit</T> at the bottom, and <T>Share</T> at the top of your own routines. The <T>&#8943;</T> on the card, and at the top of the page, holds <T>Copy to&hellip;</T>{' '}
          for other people, <T>Duplicate</T> for a second one to change, <T>Add to a program</T>,{' '}
          <T>Edit</T>, <T>View progress</T>, <T>Share&hellip;</T> on your own routines, and{' '}
          <T>Delete</T>. The page opens with no signal too, showing the routine as this device last saw
          it.
        </p>

        {/* App-only copy: Siri can start a routine only in the iPhone and iPad app (see the install
            section's comment for why words, and only words, may branch on platform). */}
        {isNativeApp() ? (
          <>
            <h3 className="help-h3">Starting one with Siri</h3>
            <p>
              Say &ldquo;Hey Siri, start Push Day in Huddle&rdquo;, with your routine&rsquo;s own name.
              &ldquo;Open Push Day in Huddle&rdquo; starts it too.
              Huddle opens and starts it, just as <T>Start</T> does, so a family routine still asks
              who&rsquo;s doing it. Siri knows the routines of whoever is on screen in Huddle, and always
              needs to hear the app&rsquo;s name. The same action is in the Shortcuts app and Spotlight,
              and it works with no signal once Siri has understood you. It needs iOS 16 or later.
            </p>
            <p>
              The first time, your iPhone asks whether to turn on Huddle&rsquo;s shortcuts, with one of
              your routines as an example. Say the phrase with Huddle open and tap <T>Turn On</T>. If Siri
              says Huddle hasn&rsquo;t added support for that, its Siri switch is off: open Huddle and
              say the phrase again so your iPhone can ask once more. If it doesn&rsquo;t, open
              Apple&rsquo;s Shortcuts app and tap the back arrow until you see its Library. Under Apps,
              tap Huddle, then the <T>i</T> button, and turn on Siri. <T>Turn on Siri</T>{' '}
              below takes you to Huddle&rsquo;s page there, and so does{' '}
              <T>App settings</T> &rarr; <T>Siri</T>, any time.
            </p>
            <SiriSetupButton />
          </>
        ) : null}

        <h3 className="help-h3">Putting them in order</h3>
        <p>
          Your routines are listed in whatever order you put them in, on the <T>Routines</T> tab and
          in the Log picker&rsquo;s shortcut alike. A routine you&rsquo;ve just made, one someone
          copies to you, or one you add from a link starts at the top. The arrows button beside the
          search opens <T>Sort routines</T>, with a check beside the one in use. To change your own
          order, tap it and then <T>Reorder routines</T> (with two or more routines); drag the
          handles, then tap <T>Done</T>.{' '}
          <ChipWait />
        </p>
        <p>
          The same sheet can show them another way on this device: <T>Recently done</T> or{' '}
          <T>Name A–Z</T>. That only changes how this phone lists them for this person, and{' '}
          <T>Your order</T> goes back. With more than a few routines, search finds one by name, or by{' '}
          a word on its card such as <T>Full body</T>, one of your tags, <T>{groupWord}</T> or <T>Timed</T>. Every card says whether a
          routine is <strong>Timed</strong> or <strong>Self-paced</strong>.
        </p>
        <p>
          This is worth two minutes if you have more than a handful: the Log page&rsquo;s{' '}
          <T>Start a routine</T> row shows the first four in your order, so the ones you put at the top
          are the ones waiting for you when you walk in. The rest are one tap away, on the
          card at the end of the row or under <T>View all</T>.
        </p>

        <h3 className="help-h3">Sharing a routine by link</h3>
        <p>
          On a routine on your own list, <T>&#8943;</T> &rarr; <T>Share&hellip;</T>, or <T>Share</T> at the top
          of the routine&rsquo;s page, makes a link to it,
          and its card is marked <strong>Shared</strong> while the link is on. The share sheet shows
          exactly what the link shows, step notes included, before you send it.{' '}
          <T>Copy link</T> copies it, and <T>Share</T> (on a phone) opens your phone&rsquo;s share sheet.
          Anyone with the link sees the routine&rsquo;s name, what kind of workout it is, its exercises, their sets, reps, times and step notes,
          and &ldquo;Shared by&rdquo; with your first name and last initial. Nothing else of yours: not
          your history, your weights, your own tags or anyone else in your household. A link you made before
          links showed sets and reps goes on without them; stop sharing and share again for one that does. <ChipWait />
        </p>
        <p>
          Someone without Huddle taps <T>Add this routine</T>, which signs them up and brings them back
          to it (someone who already has Huddle taps <T>Sign in</T> under it); then{' '}
          <T>Start</T> makes their own copy and begins it, and <T>Add it for later</T> only makes the copy (with more people
          in the account it says whose, like <T>Add to Sam&rsquo;s routines</T>; pick someone else at the top to add it
          for them). It is marked &ldquo;From&nbsp;&hellip; &middot; your copy&rdquo;. Exercises they already have
          are used as they are, and any they don&rsquo;t are added for them, with the picture, muscles and how-to
          video you gave them. Their copy is theirs to
          change; what they log is theirs too, and you never see it. Adding the same link again opens the
          copy they already have. Every plan can share and add.
        </p>
        <p>
          <T>Stop sharing</T> (in the same menu, or in the share sheet) turns the link off at once, and
          anyone who opens it is told it isn&rsquo;t active. Copies already made stay with whoever made
          them. Deleting the routine turns its link off too. A copy you added from someone else can be
          shared on too, and then reads &ldquo;Shared by&rdquo; you. A routine a trainer assigned you
          can&rsquo;t be shared. Opening your own link, or one you&rsquo;ve already added, shows{' '}
          <T>Open</T> instead of Add.
        </p>
        <p>
          <strong>When the original changes.</strong> If whoever made it changes the routine you added, your
          copy says so on its card and its page: &ldquo;Tom updated this routine&rdquo;. Tap{' '}
          <T>See what changed</T> for the list, then <T>Update my copy</T> or <T>Keep mine</T>. Nothing in
          your copy changes until you choose. Updating keeps your weights and reps on every exercise
          that stays, and never touches workouts you&rsquo;ve logged. A new how-to video, picture or muscles on an
          exercise that came with it arrive the same way, unless you have changed that exercise yourself. If you had changed your copy, the sheet
          warns you first: updating replaces those changes, but keeps the name you gave it. Keep mine
          hides it until the next change. The card&rsquo;s <T>&#8943;</T> has <T>See original</T> while the
          original is still shared. <ChipWait />
        </p>

        <h3 className="help-h3">Explore</h3>
        <p>
          When Huddle has routines to suggest, the switch at the top of the <T>Routines</T> tab has{' '}
          <T>Explore</T>. The tab opens there while you have none of your own. Tap one to see every step, then{' '}
          <T>Start</T> to begin it (it is saved to your routines too) or <T>Add it for later</T>, exactly like a shared
          link. Right after adding it for later, tap{' '}
          <T>Share with family</T> on its page to put it on everyone&rsquo;s list; later that is the Family switch in{' '}
          <T>Edit</T>. One you&rsquo;ve already added says <strong>In your routines</strong>. Explore shows as this device last saw it when
          there&rsquo;s no signal; adding one needs a connection.
        </p>

        <>
          <h3 className="help-h3">{groupWord} routines</h3>
          <p>
            With two or more people, a routine has a{' '}
            <T>{groupWord}</T> switch under its name: turn it on and the routine shows on everyone&rsquo;s{' '}
            <T>Routines</T> tab, at the top of each list, marked <strong>{groupWord}</strong>. Everyone can
            move it wherever they like in their own list with <T>Reorder routines</T>; that moves it for
            nobody else. Whoever made it, the account owner and trusted members change its steps and
            their order. Everyone else sees who manages it and can start it, but not change it. It stays when
            whoever made it is removed, because it belongs to the account owner. Turning{' '}
            <T>{groupWord}</T> off makes it an ordinary routine of the person whose list you turned it off
            in.
          </p>
          <p>
            Starting a family routine asks <strong>Who&rsquo;s doing this?</strong> and lists everyone
            you can log for. Whoever did it with you last time is already ticked (just you the first
            time), so a regular group is one tap. With three or more people, <T>Everyone</T> at the top ticks
            them all. Each person ticked gets the routine on their own Log,
            at their own step with their own pills: switch people to log for each, and each picks up
            where they left off. Each person ends it on their own, and it counts as a time done for
            each person who logged a set. <T>Who has it</T> on the routine&rsquo;s own page says when each of them last
            did it.
          </p>
          <p>
            Whatever each person logs is still their own. <T>Copy to&hellip;</T> on a family routine gives
            you an ordinary routine of your own to change. Family routines aren&rsquo;t offered where people
            can&rsquo;t see each other&rsquo;s training. <ChipWait />
          </p>
        </>

        <>
          <h3 className="help-h3">Timed routines</h3>
          <p>
            A routine has a <T>Timed</T> switch under its
            name. Turn it on and each step gets its own settings: open a step to choose{' '}
            <strong>Countdown</strong> (it counts down and moves on by itself) or <strong>Until done</strong>{' '}
            (it shows the target and waits for you), its time, the rest after it, and a step note everyone
            doing it sees (&ldquo;Easy pace&rdquo;). Cardio starts at 5:00, any other timed exercise at 0:30,
            and an exercise you count in reps Until done. A Countdown with no time yet is marked{' '}
            <strong>No time set</strong>. There is no rest after the last step of a section.
          </p>
          <p>
            Each step is one set: to do an exercise twice, open its step and tap <T>Duplicate</T>. Rest shows
            under its step, and the bar at the bottom adds it all up
            (&ldquo;About 52 min, plus 2 untimed steps&rdquo;). <T>Remove</T> is in the step too, and the
            message it leaves has an <T>Undo</T>. Turning <T>Timed</T> off hides the settings and keeps them for when you turn
            it back on, and <T>Copy to&hellip;</T> keeps them too.
          </p>
          <p>
            To repeat the workout, tap <T>+</T> at the top of it, up to 20 rounds. The row under its exercises sets
            their times together: <T>Time per exercise</T>, <T>Rest after each exercise</T> and{' '}
            <T>Rest between rounds</T>, which can be a time or <strong>Until ready</strong>. An exercise with a time of its own keeps it, and is named
            there. Set them all from there and Huddle first says which ones that replaces. A step with no time is
            counted each time it plays, so three in the workout over 4 rounds are &ldquo;plus 12 untimed
            steps&rdquo;.
          </p>
          <p>
            A warm-up and a cool-down play once, before and after the workout, however many rounds it has.
          </p>
          <p>
            To go around several exercises, tap <T>More options</T> and <T>Superset/circuit</T>. That puts an empty one in
            the workout: tap its <T>Add exercises</T>, or drag in exercises you already have. Two exercises are a{' '}
            <strong>superset</strong>, three or more a <strong>circuit</strong>. A workout can have several, each with its
            own exercises, rounds and rests, such as three rounds of strength and then two of core: add another the same
            way. Tap one&rsquo;s name to rename it (the pencil beside its title), move it, duplicate it or remove it, and
            the line between two of them to rest there. <T>Ungroup</T>, in the same place, takes the group away and keeps
            its exercises.
          </p>
          <p>
            An exercise doesn&rsquo;t have to be in one. On its own it is a plain row, before, between or after them: drag it
            there, open it and tap <T>Superset/circuit</T>, or tap <T>Add exercises</T> under the last one. Open it to
            do it for several <T>Sets</T>, with a rest between them: all its sets, then the next exercise.
          </p>
          <p>
            Each step also has your own targets: the weight and reps you&rsquo;re aiming for (just a weight, on
            a timed exercise you hold a weight for). On a family routine everyone sets their own, and whoever
            manages it sets the times. With no reps of your own you see the ones planned in the routine, or a dash
            where none are, and never anyone else&rsquo;s weight. You can add the reps you did in the review.
          </p>
          <p>
            Going heavier as you go? In a superset or circuit with two or more rounds, open a step and turn on{' '}
            <T>Different weight and reps each round</T>. Each round gets its own line, and the player shows the right
            one when you get there. Turn it off and every round uses round 1&rsquo;s numbers.
          </p>
          <p>
            <T>Start routine</T> opens the <strong>player</strong>. It counts you in for 10 seconds, then runs
            each step: a Countdown counts down and moves on by itself, with a beep for each of the last three
            seconds and, on a step of a minute or longer, a cue at halfway; an Until done step counts up until you tap{' '}
            <T>Done, continue to</T> (the next step, by name). Each step shows its picture, its note, its how-to
            video and your target; getting ready and resting, you see the next step&rsquo;s target. Rest counts
            down between steps, and the bar under the clock names what&rsquo;s next: tap it to go there now.{' '}
            <T>Lock</T>, <T>Back</T>, <T>Pause</T>, <T>Skip</T> and <T>Add time</T> are at the bottom; <T>Lock</T>{' '}
            stops a pocket from tapping anything while the timer keeps going (hold to unlock). <T>Skip</T> on a
            Countdown means you didn&rsquo;t do it: it skips the step and its rest, straight to the next
            exercise. On an Until done step it moves on like <T>Done</T>. <T>Back</T> in the first few seconds
            of a step goes to the step before; later, it starts the step on screen again. A step you go back to
            keeps what you did the first time unless you do it again. A phone call
            pauses it. If a Countdown has no time, starting asks once first and runs that step as Until done.
          </p>
          <p>
            Rather listen than look? Turn on <T>Voice cues</T>, in <T>App settings</T> or by tapping{' '}
            <T>Routine</T> at the top of the player. Turn it off in either place, at any time. As each rest starts,
            Huddle says what&rsquo;s next in this device&rsquo;s own voice, and only on this device. With no rest in
            between, it tells you 10 seconds before the change if the step is 30 seconds or longer, and again as the
            exercise starts. Self-paced routines have no voice cues.{' '}
            {isNativeApp()
              ? 'On a locked iPhone, the alert for each step says it instead of beeping, so allow notifications for Huddle. Silent mode keeps both quiet. With an Apple Watch on, iOS sends those alerts to your wrist and a locked iPhone stays quiet.'
              : 'In a browser, it speaks only while Huddle is open on screen, not with the screen locked. An iPhone\u2019s browser turns your music down for a moment while it talks.'}
          </p>
          <p>
            The bar at the top shows the warm-up, each round (or each superset and circuit, when there are several) and the
            cool-down, filling as you go, with your time so far and what&rsquo;s left. Above it is where you are, such as{' '}
            &ldquo;Circuit 1 &middot; Round 2 of 3&rdquo;. Tap it to see the whole routine; it&rsquo;s there to read, so use{' '}
            <T>Skip</T> or <T>Back</T> to move. When the workout repeats, each picture there counts the rounds
            you&rsquo;ve done, then gets a check. Between rounds you rest for the time you set, or, set to Until
            ready, until you tap <T>Ready? Start</T>. When the last step ends you see your workout&rsquo;s card, with <T>Done</T>{' '}
            to save it.
          </p>
          <p>
            On a family routine one clock runs for everyone, with a line for each person and their own target
            (a dash if they have none). On an Until done step each person taps their own check when they finish
            (or <T>All done</T> for everyone); a check only marks you done and saves nothing.{' '}
            <T>Continue to</T> moves everyone on whenever you&rsquo;re ready. Minimizing the player minimizes it for everyone doing the routine
            on this phone or iPad.
          </p>
          <p>
            Tap someone&rsquo;s name to see their exercise, with <T>Swap</T> to change it, <T>Drop out</T>, or{' '}
            <T>Add someone</T> partway. Started it on your own? <T>Add someone</T> is under <T>Routine</T> at the top, and they join at
            the step on screen.
            Whoever drops out stays on screen, dimmed: tap them to rejoin. The big picture is the exercise most
            of you are doing, and anyone doing another has it by their name. On your own, <T>Swap</T> is
            by the exercise when it has alternatives. A swap here covers the rounds still to come, today only.
          </p>
          <p>
            Anyone with their own login can also follow a family routine on <strong>their own phone</strong>.
            Each person you tick at <strong>Who&rsquo;s doing this?</strong> who has a login (it says &ldquo;Can
            follow on their own phone&rdquo; under them) is invited when you start: a notification on their phone if they use Huddle from the App Store (and have allowed
            notifications), otherwise an email. Tapping it opens the player on their phone, in step with yours.
            Someone who wasn&rsquo;t invited can tap <T>Join</T> on the routine in their <T>Routines</T> list,
            or at the top of the <T>Log</T> page, while it&rsquo;s running; <T>Start</T> offers it too. Whoever started it controls it: the other phones show &ldquo;Dad controls
            this routine&rdquo; and have one button, <T>Leave</T>, which takes you to your own last page. Until you
            save, <T>Back to the routine</T> on that page (or the invitation again) rejoins it; the steps you
            missed count as skipped. Each person logs and saves their own sets on their own phone.
          </p>
          <p>
            The starter&rsquo;s phone shows everyone invited and where they are (&ldquo;Invited, not here
            yet&rdquo;, &ldquo;On Sam&rsquo;s phone · Step 3 of 5&rdquo;, &ldquo;Left · Step 4 of 5&rdquo;, &ldquo;Not
            connected&rdquo;), and its last page leaves them to save on their own. Following needs a
            connection: a phone that loses it keeps time on its own, says it can&rsquo;t reach the starter&rsquo;s
            phone, and catches up when it&rsquo;s back. If the starter&rsquo;s phone goes quiet for a minute the
            others can tap <T>Continue on your own</T>, and the starter&rsquo;s phone then shows &ldquo;On their
            own&rdquo;, then &ldquo;Finished on their own&rdquo; once they reach the end.
          </p>
          <p>
            Minimize the player (top right) and the routine keeps going in the mini player at the bottom of every
            tab: a slim bar with the step, its time and one button. Tap it or swipe it up to open the player
            again. Its button does what the moment needs: pause, <T>Done</T>, <T>Start</T> after a rest
            between rounds, or <T>Next</T>; on a family step it shows how many have checked in, and tapping
            it shows each person&rsquo;s check. The rest timer stays
            out of the way while a routine plays. If Huddle is closed or your phone locks, the routine keeps
            time and opens where the clock says it is now; in the App Store app the phone also tells you each
            step change. A routine left waiting for an hour ends itself.
          </p>
          {isNativeApp() ? (
            <p>
              Your <strong>Lock Screen</strong> shows the step you&rsquo;re on and its time, or your rest
              timer between sets (iOS 16.2 or later). With iOS 26 or later it can also move on to each
              step while your phone is locked, and each step&rsquo;s notification replaces the last. For that
              Huddle runs a workout with Apple Health while a routine plays, and your iPhone asks you
              once if that&rsquo;s OK. To save your workouts to Apple Health, see <a href="#settings">Settings</a>.
              If you said no, everything else works the same, and you get the notifications. To change your
              answer, open the Apple Health app, tap your picture, then <T>Apps</T>, then Huddle, and turn{' '}
              <T>Workouts</T> on or off.
            </p>
          ) : null}
          {isNativeApp() ? (
            <p>
              On an <strong>Apple Watch</strong> (watchOS 10 or later), open Huddle and tap a routine, or{' '}
              <T>Log an exercise</T>, where you can say an exercise&rsquo;s name or type it. The weight and reps
              are filled in from last time: tap one and turn the Digital Crown to change it, then tap{' '}
              <T>Log set</T>. Rest runs around the edge, and your wrist gets a tap when it&rsquo;s up.{' '}
              <T>Next</T> or <T>Skip</T> takes you on, and around a superset. The button at the top left goes back to the whole
              workout: each exercise with the sets you&rsquo;ve logged today, and <T>Finish</T>. Tap an exercise you&rsquo;ve
              finished there to see its sets and correct one.
            </p>
          ) : null}
          {isNativeApp() ? (
            <p>
              On the Watch, tap the exercise&rsquo;s name to see its drawing, your notes and today&rsquo;s sets.
              Tap a set to correct or delete it, or <T>Swap exercise</T> to do something else today; your routine
              stays as it is. To log for someone else, go back to the start and tap your initial. Timed routines
              play there too, with a tap at each change. One you&rsquo;re doing with other people follows along:
              pause it or move it on from the phone, tablet or computer that&rsquo;s running it.
            </p>
          ) : null}
          {isNativeApp() ? (
            <p>
              Your iPhone can stay locked, or in another room: sets are kept on the Watch until it&rsquo;s near.
              Start a workout on your iPhone and you can carry on with it on the Watch. If you allow Apple
              Health, the Watch shows your heart rate and saves the workout to Health, and its taps come on time with
              your wrist down. If you said no, everything else works, but a tap can come late; you can change your
              answer in the Apple Health app, as above. Huddle never stores your heart rate or sends it anywhere. For one tap to Huddle, add it to your watch face: touch and hold
              the face, then tap <T>Edit</T>.
            </p>
          ) : null}
          <p>
            Starting a timed routine also starts your workout (or joins the one you have open). Nothing is
            logged while it plays: when it ends, the player shows your workout&rsquo;s card (one for each of you together; on a phone, swipe
            between them). <T>Done</T> saves it and ends the workout, for everyone who did it. <T>Keep logging</T> saves
            it and leaves the workout open, and <T>Discard</T> saves nothing.
          </p>
          <p>
            To put in the reps you counted, tap <T>Log reps</T>. Once they are all in, it says{' '}
            <T>Review</T>. Where a number is missing, <T>Add weights</T> or <T>Log reps</T> comes first, in Done&rsquo;s
            place. Each exercise there is
            one line with its rounds together, starting from the time each round actually took and the weight
            and reps from your own targets in the routine (nothing else is filled in); a skipped round shows a dash (a
            Countdown you skipped, or any step left in its first 5 seconds, counts as skipped). Tap a line to change it: the weight
            (or one for each round, with <T>Different weight each round</T>), each round&rsquo;s reps or time, which rounds you did, or not to save it at all. If you did another exercise, tap <T>Swap</T> in there and
            say which, for every round or just some, and turn on <T>Keep for next time</T> to do it from now on. Together, each
            person has a tab. Where nobody counted reps, the line shows the time instead, and <T>Log reps</T> is there if
            you did. A weight nobody knows is an empty box with <strong>Add</strong> beside it; type it in if you know it,
            or leave it: it still saves as done, with that number not recorded. Tap{' '}
            <T>Done</T> to go back to the card. A set you logged on the Log page
            during the routine shows as saved and is never logged twice.
          </p>
          <p>
            <T>Remember these weights</T> keeps the weights you used for the next time you do this routine; the reps
            are asked each time. They stay this routine&rsquo;s own: what you lift outside it doesn&rsquo;t change
            them, and every set counts in your History and records either way. If a weight was easy, or you&rsquo;ve
            lately done 12 reps with more on your own, the review offers one small step up, like{' '}
            <T>Try 27.5 lb next time</T>. Tap it to take it, or leave it.
          </p>
          <p>
            Every step saves its time. A set with no weight or no reps recorded still counts as a set and a
            workout, but not toward records or volume. A hold&rsquo;s time can be changed before saving: a Countdown you leave
            as it is counts as held for all of it, longest time included.
            End a routine before doing any of it and it just ends, with nothing to save. Minimizing its last page
            keeps it on this device, with an &ldquo;Unsaved routine from 6:10 PM&rdquo; card on the Log page until you
            save it; it&rsquo;s never saved without you, and only one waits at a time. A routine saved days later
            goes into the workout it was done in, never today&rsquo;s. Starting, playing and saving a routine
            all work offline; making or changing one needs a connection. <ChipGo />
          </p>
        </>

        <h3 className="help-h3">Running one</h3>
        <p>
          Start it from the <T>Routines</T> tab, or from the <T>Start a routine</T> shortcut at the top
          of the Log picker. <ChipGo />
        </p>
        <p>
          A card appears at the top of the Log tab with the routine&rsquo;s name, your position
          (&ldquo;3 of 6&rdquo;), and a row of pictures, with the current exercise outlined. A picture
          gets a green check once you&rsquo;ve logged a set for it in this routine (one you did earlier in the
          same workout doesn&rsquo;t count); one you moved past without logging
          anything gets a dashed outline, so a skip stays obvious. Tap any picture to jump straight to
          that exercise.
        </p>
        <p>
          Tap <T>Next</T> in the bar at the bottom to move to the next exercise you haven&rsquo;t done. When
          every exercise has its check, <T>End routine</T> at the top of the card becomes{' '}
          <T>Finish routine</T>. The bar at the bottom
          says <T>Finish</T> then too.
        </p>
        <p>
          The bar at the bottom stays with you on every tab, with the exercise you&rsquo;re on, what
          comes next and your rest timer. Tap it to go back to that exercise.
        </p>
        <p>
          Once every exercise is done, <T>Finish routine</T> shows your workout&rsquo;s card.{' '}
          <T>End workout</T> ends both, and <T>Keep logging</T> puts the routine away and keeps your
          workout going.
        </p>
        <p>
          With exercises still to do, a routine and a workout are separate: your workout keeps going
          until you end it. <T>End routine</T> asks which one you mean, showing how many steps you did
          and skipped. So does <T>End workout</T>, which a bigger screen also has in the bar at the
          bottom while a routine is running:
        </p>
        <ul>
          <li>
            <T>End routine &amp; workout</T> ends both.
          </li>
          <li>
            <T>End routine only</T> puts the routine away and keeps your workout going, on the
            exercise you&rsquo;re on.
          </li>
          <li>
            <T>Back to routine</T> changes nothing.
          </li>
        </ul>
        <p>
          Before you&rsquo;ve logged anything there&rsquo;s no workout yet, so it just offers{' '}
          <T>End routine</T>.
        </p>
        <p>
          The question shows a card for your whole workout: its exercises, sets and time, and a line for
          each new best you set. Once you&rsquo;ve logged a set in the routine, it also says which time
          this is (&ldquo;6th time&rdquo;). There&rsquo;s no second card after you choose. If you ended
          your workout too, it&rsquo;s saved to History. This works the same with no signal: the routine
          is counted once its sets sync.
        </p>

        {hasEarlyAccess(auth?.account, EARLY_ACCESS.PROGRAMS) ? <ProgramsHelp /> : null}

        <h3 className="help-h3">How often, and how it&rsquo;s going</h3>
        <p>
          Each routine on the <T>Routines</T> tab says how many times it&rsquo;s been done and when
          last. A routine counts as done once you&rsquo;ve logged at least one set in it.
        </p>
        <p>
          Tap <T>View progress</T> on its <T>&#8943;</T>, or the routine under <T>Your routines</T> on Trends, for
          its own page: how often you do it, how each exercise is going in it, and each time you did it, with its
          length. The times down the page follow the <strong>4 weeks</strong>, <strong>12 weeks</strong> or{' '}
          <strong>All</strong> at the top. Tap an exercise for its whole story, or a time to see that workout in
          History. The exercises count only the sets you did in this routine, so a lift you also do on its own can
          read differently there.
        </p>
        <p>
          Changing a routine keeps its history: moving, renaming or adding an exercise doesn&rsquo;t reset the
          others, and one you take out moves to <T>No longer in it</T>. A routine you delete stays on Trends for
          the times you did it.
        </p>
        <p>
          <T>Who has it</T> lists everybody else with the routine, whether you copied it to them or it&rsquo;s
          a family routine: when each last did it and how many of its exercises they did, or{' '}
          <T>Not done yet</T>. You see the people you can already see in Huddle, and nobody else.
        </p>
        <p>
          On <T>Free</T> a routine&rsquo;s page covers the last 90 days, like History. How many times you&rsquo;ve done a routine always counts every time, so the
          screen at the end of a routine never calls your tenth time your first. See{' '}
          <a href="#plan">Free and Plus</a>.
        </p>
        <p>
          In <a href="#history">History</a>, each workout is headed by its date, with the routine&rsquo;s
          name over the exercises you did in it. An exercise you did in two routines is listed under both,
          each with its own sets. Anything you logged outside the routine is listed below
          them, under <T>Also in this workout</T>. A routine you discard without saving any sets
          isn&rsquo;t named there.
        </p>
        <p>
          A routine&rsquo;s progress works with no signal. Only <T>Who has it</T> needs a connection the first
          time; after that it shows what it last read. On a new device with no connection, the{' '}
          <T>Routines</T> tab says routines need a connection the first time, instead of saying you have none.
        </p>

        <h3 className="help-h3">Going off-script</h3>
        <ul>
          <li>
            <strong>Something else came up.</strong> Back out to the picker and log any exercise you
            like. Your routine position is untouched. Carry on where you left off.
          </li>
          <li>
            <strong>Cutting it short.</strong> Tap <T>End routine</T>, from any step. Nothing you
            logged is affected, and <T>End routine only</T> leaves you exactly where you are.
          </li>
          <li>
            <strong>The machine was taken.</strong> Tap a later pill, do that one, then tap back.
            The ones you&rsquo;ve done stay green while you fill in the gap.
          </li>
        </ul>
        <p>
          A running routine survives closing the app or reloading the page. It resumes at the
          same position.
        </p>

        <h3 className="help-h3">Sharing one with someone else</h3>
        <p>
          Tap <T>Copy to&hellip;</T> on any routine to give another person their own copy. It&rsquo;s
          independent from that moment on: they can reorder or delete theirs without touching yours.
          You&rsquo;re in the list too: copying a routine to its own person makes a second copy to
          change, like a lighter week or a shorter version. That copy is named with
          &ldquo;(copy)&rdquo; on the end (&ldquo;Push Day (copy)&rdquo;, then &ldquo;(copy 2)&rdquo;), so
          you can tell the two apart; a copy for someone else keeps the routine&rsquo;s name.{' '}
          <ChipWait />
        </p>
      </Section>

      <Section id="history" title="History">
        <p className="help-lede">History answers one question: what did I do on this day?</p>
        <p>
          Workouts are listed newest first, each with its date, its time (or a start&ndash;end range),
          every exercise and every set. Personal records are badged where they happened, and the
          badge says which kind: a double chevron for a top weight, a trophy for your best single
          effort (an estimated 1RM, the most reps on a bodyweight exercise, or the least help on an assisted machine), and a clock for the
          longest time on a Time exercise. A whole-workout record sits next to the exercise name
          rather than on one set, because no single set is the answer to &ldquo;most volume&rdquo;.
          <T>What the record badges mean</T>, above the list, shows every shape with its name. See{' '}
          <a href="#prs">PRs</a> for what each one means.
        </p>
        <p>
          <strong>Records look the same everywhere.</strong> The same shapes, in the same single
          color, mark a record on the Log tab while you are still lifting &mdash; on the set you
          just logged, and beside the exercise in <T>This workout</T> &mdash; and here
          afterwards. A record marks the set that <em>beat</em> your previous best, so matching your
          best again is not marked a second time.
        </p>
        <p>
          On <T>Free</T> this shows the last 90 days. Everything before that is still saved in your
          full history. See <a href="#plan">Free and Plus</a>.
        </p>

        <h3 className="help-h3">Getting it all again</h3>
        <p>
          History keeps itself up to date. Each time you open the app it checks with Huddle and
          fetches only what changed, including anything logged on another phone or tablet. If it
          ever looks wrong, <strong>reload the page while you&rsquo;re on History</strong>, or, in
          the app on your Home Screen, <strong>pull down from the top of History</strong>. That
          downloads the whole History again for the person you&rsquo;re viewing. Without a
          connection you keep seeing what&rsquo;s already on this device, and the download happens
          once you&rsquo;re back online.
        </p>

        <h3 className="help-h3">Finding something</h3>
        <ul>
          <li><strong>Search</strong> by exercise name.</li>
          <li>
            <strong>Search by date</strong> with the calendar button beside the search box. Days you
            trained carry a dot; tap one to see just that day&rsquo;s workouts, with every set.
            A workout that ran past midnight counts on both days, and its heading shows both dates.
            Tap the date chip to pick another day, or its &times; to see everything again.
          </li>
          <li><strong>Tag chips</strong> narrow the list to a category you&rsquo;ve defined.</li>
          <li>
            <strong>Tap an exercise name</strong> inside a workout to open its page, reading that
            workout. Its recent workouts are there too, with <T>All workouts</T> below them for only the
            ones it was in, and Back returns you to where you were.
          </li>
        </ul>

        <h3 className="help-h3">Fixing an old workout</h3>
        <p>
          Tap <T>Edit</T> on a workout and it opens on a page of its own, with a dark bar at the top that says
          which one you are editing, so you can&rsquo;t mistake it for today&rsquo;s. Add a set you forgot or
          correct a number; the button says which day the set goes to. Tap <T>Done</T> when finished, and
          you are back in History. Going back or reloading finishes it too. A routine is always
          today&rsquo;s workout, so there are none to start until you are done.
        </p>
        <p>
          Tap its time, at the top, to change when it was. With an exercise open, <T>&larr; Workout</T>{' '}
          brings that back. Nothing changes until you tap{' '}
          <T>Save</T>.
        </p>
        <ul>
          <li>
            <strong>The day and Start</strong> move the whole workout, sets and all, and keep how long
            it lasted.
          </li>
          <li>
            <strong>End</strong> changes only when it finished &mdash; for when you tapped{' '}
            <T>End workout</T> long after your last set. An end earlier than the start means the next day, so a
            workout can run past midnight, for up to 12 hours. Clear it and the workout has no length,
            which is how a past workout starts out.
          </li>
          <li>A workout still in progress has no End to change: it ends when you end it.</li>
        </ul>
        <p>
          A time a workout can&rsquo;t have, such as one in the future or an end before the start, is
          explained there, and nothing changes until you fix it. Changing a workout&rsquo;s times needs
          a connection.
        </p>
        <p>
          <T>Delete workout</T> removes the whole thing, with every set in it, and your PRs and Trends
          are worked out again without it. It asks first, because it can&rsquo;t be undone. A workout
          still in progress has to be ended before it can be deleted. <ChipWait />
        </p>

        <h3 className="help-h3">Logging something you did days ago</h3>
        <p>
          <T>&middot;&middot;&middot;</T> (beside the search) &rarr; <T>Log a past workout</T> creates a workout on a date you choose, today or
          earlier, so you can backfill one you did away from your phone. <ChipWait />
        </p>

        <Note title="Backfilled sets have no rest times">
          <p>
            Huddle records rest between sets by watching the clock while you actually train. A workout
            typed in afterwards, or a set added to an old workout, honestly has no rest
            time to record, so it&rsquo;s left blank rather than invented. It has no effect on your
            records or your volume.
          </p>
        </Note>

        <p>
          <T>&middot;&middot;&middot;</T> &rarr; <T>Export data</T> downloads this person&rsquo;s complete history as a
          CSV. <ChipWait />
        </p>
      </Section>

      <Section id="prs" title="PRs">
        <p className="help-lede">Your best for every exercise you&rsquo;ve done, on one board.</p>
        <p>
          Records are recomputed from your actual logged sets rather than stored when they happen.
          So correcting a wrong entry corrects the record, and deleting a set that
          shouldn&rsquo;t have counted removes it from the board.
        </p>
        <p>
          On <T>Free</T> the board covers the last 90 days; <T>Plus</T> makes it all-time. Either
          way, a set is only <strong>celebrated</strong> as a new PR if it beats{' '}
          <strong>everything</strong> you have logged. On Free, the record marks on History and on
          the Trends chart compare within the 90 days you can see. See <a href="#plan">Free and Plus</a>.
        </p>
        <p>
          <T>Record</T> chooses which best the board is showing &mdash; the same five measures an
          exercise&rsquo;s page in Trends plots, then two for cardio. Volume and Reps{' '}
          <strong>add up a whole workout&rsquo;s sets</strong> of that exercise; the rest measure a{' '}
          <strong>single best set</strong>:
        </p>
        <HelpTable
          head={['Record', 'What it shows']}
          rows={Object.values({ ...EXERCISE_METRICS, ...DISTANCE_METRICS }).map((m) => [m.label, [m.about, m.recordMeaning].filter(Boolean).join(' ')])}
        />
        <p>
          Some of these do not apply to every exercise. Top weight skips a pull-up and an unweighted
          hold. Best set skips those, and every Time exercise. Reps skips a Time exercise. Distance and Pace
          skip everything logged without a distance. The row
          then shows that exercise&rsquo;s best effort in gray, and says why underneath. Those rows
          drop to the bottom when you sort by the record, and stay in place under the other two sorts.
        </p>
        <p>
          The round button beside the search sorts the board: <strong>Most recent</strong> (the default: what got better
          lately), <strong>Name A&ndash;Z</strong>, or best-first on whichever record you picked.
          Tap a row to open that exercise&rsquo;s page: its chart, its records and its history.
          The same search and tag filters from History work here too.
        </p>

        <Note title="Not everything is ranked the same way">
          <p>Comparing sets fairly depends on what the exercise is, so Huddle uses four different rules:</p>
          <ul>
            <li><strong>A loaded lift</strong> is ranked by estimated 1RM, which combines weight and reps.</li>
            <li>
              <strong>A bodyweight exercise</strong> has no weight to estimate from, so it&rsquo;s
              ranked by reps. That&rsquo;s why those rows show a rep count rather than a weight.
              Once you add weight to one, your best weighted set leads, however many reps you did without. Your most
              reps at bodyweight is still a record of its own, celebrated and marked when you beat it.
            </li>
            <li>
              <strong>An assisted machine</strong> (Assisted Pull-up Machine and Assisted Dip Machine) lifts part
              of you, so its number is <T>Help</T> and less is better. Between two sets with the same help, more
              reps wins, and a set with 0, no help at all, beats them all. Help is not weight you lifted, so it
              counts as reps and adds nothing to your pounds.
            </li>
            <li><strong>A Time exercise</strong> is ranked by its longest time, or its longest distance once you log one.</li>
          </ul>
          <p>
            When two lifts tie, the one with more weight on it holds the record. If they match exactly,
            it stays with the workout that set it first.
          </p>
        </Note>

        <h3 className="help-h3">What gets celebrated, and when</h3>
        <p>
          Break a record while you&rsquo;re logging and Huddle says so on the spot, with a
          full-screen burst you dismiss when you&rsquo;re ready &mdash; it won&rsquo;t vanish on a
          timer while you&rsquo;re mid-conversation. These records trigger it:
        </p>
        <ul>
          <li>
            <strong>Est. 1RM</strong> &mdash; your best single effort. On a bodyweight exercise this
            is your rep count, on an assisted machine your least help, and on a Time exercise it&rsquo;s your longest time. Matching your best
            estimate with more weight on the bar counts too: 100 lb &times; 8 after 95 lb &times; 10
            (both an estimated 126.7) is a new record, while the other way round is not.
          </li>
          <li>
            <strong>Top weight</strong> &mdash; the heaviest you&rsquo;ve ever loaded this exercise.
            It&rsquo;s the one record nothing can inflate: you have to actually lift more. A
            bodyweight exercise has no weight to beat and an assisted machine only takes weight off, so it never fires there; a{' '}
            <em>weighted</em> hold does have one, and gets it.
          </li>
          <li>
            <strong>Volume</strong> &mdash; the most total work you&rsquo;ve ever done of one
            exercise in a single workout. This one fires once per workout, on the set that passes
            your old record, not again on every set after it. Volume is weight &times; reps added
            up; on a bodyweight exercise it&rsquo;s your total reps, and on a Time exercise your total time.
            Your first workout of an exercise sets the baseline, so volume can only be beaten from
            your second workout on. An assisted machine has no volume record, because more help makes more
            reps easy.
          </li>
          <li>
            <strong>Longest distance</strong> and <strong>Best pace</strong> (or Best speed) &mdash; for
            cardio you log with a distance, in place of the three above. The first distance you log is
            the one to beat.
          </li>
        </ul>
        <p>
          Take more than one at once and you get a single celebration listing all of them, not a
          queue of pop-ups. It shows the exercise, your new number and how much you beat your old best
          by. Each type has its own icon, and the same icons mark the sets in History so you can tell
          at a glance which kind of record each one was.
        </p>
        <p>
          Once at least three workouts have raised your best, the card has a second page. Swipe, or tap{' '}
          <strong>See your climb</strong>, to see every best that led to this one and how far
          you&rsquo;ve come. It draws from your History, so on the Free plan it covers the last 90 days.
        </p>
        <p>
          Your <strong>very first set in Huddle</strong> gets a card of its own, to say you&rsquo;ve
          begun. After that, the <strong>first workout you do an exercise in</strong> sets your
          starting marks, so it stays quiet: when a set beats the ones before it, a line above the button says{' '}
          <strong>Best so far today</strong> instead. Your best still shows on the exercise. History,
          the Family page and the card at the end do mark a set that beats the ones before it, and from the next workout on, beating it is a new PR.
        </p>
        <p>
          Huddle stays quiet only once it has checked with the server that you really
          haven&rsquo;t done that exercise before. With no signal it can&rsquo;t check, so a set that
          might be a record gets the full &ldquo;New PR!&rdquo; &mdash; it would rather celebrate twice than
          miss a real record.
        </p>
        <p>
          <strong>This all works with no signal.</strong> Records are worked out on your device from
          what it already knows, so a PR in a basement gym is celebrated the moment you log it,
          exactly as it would be at home. Nothing waits on the server.
        </p>
        <p>
          While you&rsquo;re logging, if the numbers on screen are within a rep or two of your best,
          a small line above the button tells you how close you are.
        </p>

        <h3 className="help-h3">Two numbers that disagree on purpose</h3>
        <p>
          On an exercise screen you may see both a <strong>heaviest weight</strong> and a{' '}
          <strong>best estimated 1RM</strong>, and they often name different sets. 185&nbsp;lb for 8
          estimates to about 234&nbsp;lb and outranks a 225&nbsp;lb single. One is the most you have
          lifted; the other is the most the estimate thinks you could. Both are worth knowing, so both
          are shown, and the estimate always names the set behind it.
        </p>

        <Note title="How the estimate is calculated">
          <p>Huddle uses <strong>Epley&rsquo;s formula</strong>, the most common one in strength training:</p>
          <p className="help-formula">estimated 1RM = weight &times; (1 + reps &divide; 30)</p>
          <p>
            So 185&nbsp;lb for 8 reps gives 185 &times; (1 + 8/30) = <strong>234.3&nbsp;lb</strong>. A
            single rep is already a one-rep max, so a set of 1 is reported as the weight itself rather
            than being inflated by the formula.
          </p>
          <p>
            <strong>Only the first 12 reps of a set count towards the estimate.</strong> Every 1RM
            formula drifts optimistic at high rep counts &mdash; uncapped, 135&nbsp;lb for 30 reps
            would estimate to 270&nbsp;lb and out-rank a genuine 225&nbsp;lb triple. So a set of 20
            is scored as if it were a set of 12. Doing more reps never lowers your estimate; past 12
            it simply stops raising it, and the extra work still counts towards your volume and rep
            records.
          </p>
          <p>
            It&rsquo;s an estimate, not a measurement. Other apps and calculators may use Brzycki or
            Lombardi instead and give a different number for the same set. None of them is wrong.
            They simply disagree. What matters is that Huddle applies one formula consistently, so
            your numbers are always comparable to your own past numbers.
          </p>
          <p>
            Two sets never go through it at all: a <strong>bodyweight</strong> set, because Epley
            multiplies the weight and any weight of 0 stays 0 no matter the reps, so those rank on
            reps instead. And a <strong>hold</strong> has no rep count to estimate from, and ranks
            on seconds.
          </p>
          <p>
            A lift saved with <strong>0 reps</strong> is a missed attempt. It stays in your history, and it
            is never a record.
          </p>
        </Note>
      </Section>

      <Section id="trends" title="Trends">
        <p className="help-lede">
          History tells you about a day and PRs tell you about a lifetime. Trends is the shape in
          between.
        </p>
        <p>
          <strong>4 weeks</strong>, <strong>12 weeks</strong> and <strong>All</strong> at the top set the time
          for everything down to the muscles, and stay in view as you scroll. <T>Free</T> has{' '}
          <strong>4 weeks</strong> and <strong>90 days</strong>, as far back as Free shows. Every chart also carries a <strong>?</strong> that
          explains its own marks in plain English. Tap it whenever a chart surprises you.
        </p>

        <h3 className="help-h3">The chart at the top</h3>
        <p>
          The big number is the whole time you picked, and the line under it compares that with the same length
          of time just before. Tap <strong>Workouts</strong>, <strong>Volume</strong>, <strong>Sets</strong>,{' '}
          <strong>Reps</strong> or <strong>Time</strong> to count something else:
        </p>
        <HelpTable
          head={['Metric', 'What it counts']}
          rows={Object.values(WEEKLY_METRICS).map((m) => [m.title ?? m.label, m.barMeaning])}
        />
        <ul>
          <li>
            There is one bar per week, starting Monday, or one per month once <strong>All</strong> covers more
            than about six months.
          </li>
          <li>
            <strong>Tap a bar</strong> to read it, then tap the line under the chart to see those workouts in
            History.
          </li>
          <li>
            The <strong>dashed line</strong> is an average week of the time before. It is there only when you
            were already training then, and never on <strong>All</strong>. Nor is it there on Free&rsquo;s 12
            weeks, because the 12 before them are past what Free shows.
          </li>
        </ul>
        <p>
          The flame counts how many <strong>weeks in a row</strong> you have trained: all of them, not just the
          time you picked. A week you haven&rsquo;t trained in yet doesn&rsquo;t end it until the week is over.
          Tap it to see when it began and your longest. On <T>Free</T> it can show{' '}
          <strong>13+ weeks in a row</strong>: that is as far back as Free shows, so it may be longer.
        </p>

        <h3 className="help-h3">Your exercises</h3>
        {/* Read from the cards' own "?" copy, so the two cannot disagree (user-facing-help.md). */}
        {EXERCISE_LIST_HELP.lines.map((line) => (
          <p key={line}>{line}</p>
        ))}

        <h3 className="help-h3">Your routines</h3>
        {ROUTINE_LIST_HELP.lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
        <p>It is there only when you did a routine in the time you picked.</p>

        <h3 className="help-h3">Worth a look</h3>
        <p>
          One or two things you might not notice by scrolling, and nothing at all when there is nothing to say:
        </p>
        <ul>
          <li>
            <strong>A lift that has been level</strong>: one you still train, whose best hasn&rsquo;t moved for 8
            weeks or more.
          </li>
          <li>
            <strong>A muscle left out</strong>: one you usually train that has had no sets for 3 weeks or more,
            while you kept training others.
          </li>
        </ul>
        <p>
          These are facts, not advice: holding steady or resting something can be the plan. They don&rsquo;t
          change with the time you pick.
        </p>

        <h3 className="help-h3">Muscles worked</h3>
        {MUSCLE_MAP_HELP.lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
        <p>
          The body is the one you picked in an exercise&rsquo;s About sheet. Every shade on it is also a
          row underneath, with the muscle&rsquo;s name and its number of sets. <strong>Tap a row</strong> to see
          which exercises worked it. The bodies are drawn only
          when the muscle highlighter is on (<a href="#settings" className="help-inline-link">Settings</a>);
          with it off, the card keeps the rows.
        </p>

        <h3 className="help-h3">Your calendar</h3>
        <p>
          One square per day; the darker the square, the more you did. A day is shaded by its sets or
          by its minutes of active time, whichever is more, so a 40-minute run is a dark square even
          though it is one set. Tap a square for that day&rsquo;s totals, then <strong>See workout</strong> to
          open it in History.
        </p>
        <Note title="The calendar ignores the time you picked">
          <p>
            It always shows the last six months. Four weeks would be four
            columns wide and look broken; five years would be unreadable on a phone. The shading also
            uses fixed thresholds rather than scaling to your own history, so a dark square means the
            same thing for you in March as it does for your son in August.
          </p>
          <p>
            On <T>Free</T> the calendar still spans six months, but only the last 90 days can be filled
            in. That is as far back as Free shows. See <a href="#plan">Free and Plus</a>.
          </p>
        </Note>

        <h3 className="help-h3">An exercise&rsquo;s own page</h3>
        <p>
          Tap an exercise anywhere on Trends, PRs or History for its whole story: a
          chart, its records and the way to its history. Tap or slide along the chart to read any workout, with
          the note you left on that exercise that day, and <T>See workout</T> opens it. Back takes you
          to where you opened it from, so you can pick another.
        </p>
        <p>
          The numbers under the chart are the workout you are reading, and each is also a button that draws it.
          Three of a lift&rsquo;s five measure a{' '}
          <strong>single best set</strong>; two <strong>add up every set</strong> of the workout. Reading one as the
          other will quietly mislead you about your own training, so the labels are worth knowing:
        </p>
        <HelpTable
          head={['Metric', 'Each dot is']}
          rows={Object.values(EXERCISE_METRICS).map((m) => [m.label, m.dotMeaning])}
        />
        <p>A Time exercise (a plank, a stretch) has two of its own instead, drawn in minutes and seconds:</p>
        <HelpTable
          head={['Metric', 'Each dot is']}
          rows={Object.values(TIME_METRICS).map((m) => [m.label, m.dotMeaning])}
        />
        <p>A run, a ride or a row logged with a distance has these, and its total time:</p>
        <HelpTable
          head={['Metric', 'Each dot is']}
          rows={Object.values(DISTANCE_METRICS).map((m) => [m.label, m.dotMeaning])}
        />

        <Note title="Four things about this chart that catch people out">
          <ul>
            <li>
              <strong>A dot is one workout, not one day.</strong> Two workouts on a Tuesday put two
              dots on the same date.
            </li>
            <li>
              <strong>A larger dot is a personal record</strong>, judged by the rules in the{' '}
              <Jump to="prs">PRs</Jump> section, whatever metric you&rsquo;re currently viewing. So a
              larger dot is not always the highest point on the chart in front of you.
            </li>
            <li>
              <strong>Dots are spaced evenly.</strong> The gap between two of them shows how many
              workouts apart they were, not how much time passed.
            </li>
            <li>
              <strong>A bodyweight exercise has two metrics, not five.</strong> With no added weight there is
              nothing to estimate from, so it shows <strong>Most reps</strong>, your best single set, and{' '}
              <strong>Total reps</strong>.
            </li>
          </ul>
        </Note>
        <p>
          Below the chart are its last three workouts, set by set; tap one to open it, or <T>All workouts</T> for every
          one it appears in, filtered for you in History. While you&rsquo;re logging, <T>Progress &amp; history</T> at the
          top of an exercise opens this page, and <T>Back to logging</T> takes you back to your set.
        </p>
        <p>
          Then come this exercise&rsquo;s records: <T>all time</T>, or on Free from
          the last 90 days. Tap one to open the workout it was set in. A lift you have done for at least three
          different rep counts also shows your <T>Best at each rep count</T>, for when you are choosing a weight.
        </p>
      </Section>

      <Section id="family" title="Family">
        <p className="help-lede">
          One page for what your household has done: the time you&rsquo;ve trained together, everyone&rsquo;s week,
          how far each person has come, and a journal of the days. It&rsquo;s first in the account menu, for a
          household of two or more.
        </p>
        <ul>
          <li>
            <strong>Time together</strong> counts a workout when a routine was started for more than one of you
            (<a href="#routines">Who&rsquo;s doing this?</a>). Two people logging on their own at the same time
            aren&rsquo;t counted. A workout&rsquo;s time is counted once, however many of you were in it, and the
            bars are the last 12 months.
          </li>
          <li>
            <strong>This week</strong> has a mark for each day a person trained, in their own color, and a soft
            shape around the people who trained together. The arrows go back a week at a time.
          </li>
          <li>
            <strong>Since they started</strong> gives each person one line: the exercise they have come back to
            most, from their first weight to their best. Someone with nothing that has gone up yet has no line.
          </li>
          <li>
            <strong>Day by day</strong> lists the workouts, with new PRs and first times under the workout they
            happened in, your 10th, 25th, 50th and 100th workout together, and what you did a year ago today.
            Tap a row to open that workout in that person&rsquo;s History.
          </li>
        </ul>
        <p>
          Nobody is ranked: people stay in the household&rsquo;s order, and a PR is against that person&rsquo;s own
          best. Body weight, check-ins and notes never show here. Anyone whose login can see the whole household
          sees the same page. A trainer&rsquo;s account doesn&rsquo;t have it.
        </p>
        <p>
          On <T>Free</T> the page covers the last 90 days, like History. Once a household has more saved than
          that, first times, milestones and a year ago are left out, because the page can&rsquo;t see far enough
          back to be sure of them. It works with no signal once each person&rsquo;s workouts have loaded on this
          device.
        </p>
      </Section>

      <Section id="personal" title="Notes, tags and favorites">
        <p className="help-lede">
          Five ways to make an exercise yours. All of them are per person. Your setup for the
          leg press has nothing to do with your son&rsquo;s.
        </p>
        <p>
          The star sits beside the exercise&rsquo;s name. Under the name, the <T>Note</T> button adds a
          note for this workout, and the rest live behind <T>Customize</T> beside it.
        </p>
        <p>
          For an exercise your household added, <T>Customize</T> also lets whoever added it, or the
          account owner, switch it between <strong>Weight &amp; reps</strong> and{' '}
          <strong>Bodyweight</strong>. That only changes how the first set asks for a weight; nothing
          you logged changes. <ChipWait />
        </p>
        <p>
          The line just under the name, starting with a little figure in a circle, names the main
          muscles the exercise works. Tap it, or the exercise&rsquo;s drawing, to see every one named: the primary muscles and the secondary ones. With the
          muscle highlighter on, they are also drawn on a body, front and back: the primary muscles
          in solid red, the secondary ones lighter. It draws a male body until you switch to female
          with the buttons under it. That choice is per person, holds for every exercise, and is saved
          on this device. All of this works offline.
        </p>
        <p>
          The muscle highlighter is off until the account owner turns it on in{' '}
          <a href="#settings" className="help-inline-link">Settings</a>. While it&rsquo;s off, the
          muscles are still listed by name; only the drawings are left out.
        </p>
        <p>
          Nearly every exercise in Huddle&rsquo;s library also has a how-to video: the <T>How-to</T> button
          beside <T>Note</T>. Tap it and the video opens on its own. You can{' '}
          <a href="#own" className="help-inline-link">add one to your own exercises</a>. When an exercise has no
          video, or its video was taken off YouTube, there&rsquo;s no{' '}
          <T>How-to</T> button, unless it has a bar to load. Nothing downloads until you
          press play, and it starts with the sound off. Use the player&rsquo;s own controls to turn it
          up or go full screen. The video needs a connection; the muscles beside it don&rsquo;t. Under a video that
          came with a routine someone shared, <T>Report this video</T> tells us about one that shouldn&rsquo;t be
          there.
        </p>
        <h3>Which plates go on the bar</h3>
        <p>
          On an exercise with a bar, <T>How-to</T> also draws the plates for one side of it, for the weight on
          the screen: the heaviest first, in the order they go on. If your plates can&rsquo;t make that weight,
          it shows the closest they can. It works offline.
        </p>
        <ul>
          <li>
            <strong>Your bar.</strong> A bar counts as 45 lb (20 kg), an EZ bar as 25 lb (10 kg) and a trap bar as
            60 lb (25 kg) until you change it in <T>Customize</T>, to any weight: 33, 35 or 44 lb, for
            example. It&rsquo;s per person and per exercise.
          </li>
          <li>
            <strong>Your plates.</strong> It starts with a full gym set. If you lift at home, the account owner
            can say how many pairs you own in <T>App settings</T> &rarr; <T>Your plates</T>. It&rsquo;s one list
            for everyone, and it&rsquo;s where 55 lb plates are turned on.
          </li>
          <li>
            <strong>Small plates.</strong> If you have change plates, 1.25 lb down to 0.25 lb (1 kg down to
            0.25 kg), add them under <T>Small plates</T> in the same place. They go on last, to make weights
            the ordinary plates can&rsquo;t.
          </li>
          <li>
            <strong>Machines you load with plates.</strong> Turn on <T>Show them in How-to</T> in the
            exercise&rsquo;s <T>Customize</T>, and enter what the empty machine weighs if you count it.
          </li>
        </ul>
        <p>
          You can look before you choose. When you search for an exercise, on Log or while building a
          routine, each result shows a drawing of the exercise and the muscles it mainly works, and
          the <T>i</T> button at the end shows its muscles and video without picking it. On History
          and PRs, tap an exercise, then <T>Muscles and video</T> on its page.
        </p>
        <p>
          Exercises you or your household added show the picture chosen for them, or a dumbbell if
          nobody chose one, with who created them under the name. Worth knowing: in a web browser with no connection, a library drawing
          you haven&rsquo;t seen yet shows the dumbbell too, until you&rsquo;re back online.
        </p>
        <p>
          When you add your own exercise you can pick its muscles too. Huddle suggests a starting
          point from the closest exercise in its library, and the <T>Muscles worked</T> row says what
          is set; tap it to change them. They are grouped by body area; open one and tap a muscle
          once to make it primary (dark red), again for secondary (lighter red), and a third time to
          clear it. Each body area shows what is picked in it. That part works offline. Changing them later, from <T>Customize</T>, needs a
          connection, and only whoever added the exercise or the account owner can. Closing that
          window saves a change you made there.
        </p>
        <HelpTable
          head={['What', 'Does', 'Offline?']}
          rows={[
            ['Favorite', 'Pins the exercise to the top of your Log picker.', <ChipGo key="f" short />],
            [
              'Note for this workout',
              'Attached to this one workout. Shows up on the “Last time” card next time, and in History.',
              <ChipGo key="s" short />,
            ],
            [
              'Standing note',
              'A permanent reminder shown every time you do this exercise: “keep elbows tucked”, “bad knee, go light”.',
              <ChipWait key="n" short />,
            ],
            [
              'Tags',
              'Your own categories: Push, Pull, Legs, Rehab. Filter History and PRs by them. Routines can use the same tags.',
              <ChipWait key="t" short />,
            ],
            [
              'Setup fields',
              'Numbers you’d otherwise re-find every time: seat height, pin position, bench angle. Each person stores their own value for the same field.',
              <ChipWait key="c" short />,
            ],
          ]}
        />
        <p>
          Setup values appear as small pills on the exercise screen (<strong>Seat height: 4</strong>)
          and tapping one changes it. To clear any note, save it empty.
        </p>
      </Section>

      <Section id="body-weight" title="Body weight">
        <p className="help-lede">
          A page of your own for what you weigh: the latest, a line of how it has moved, and every day you
          added. It&rsquo;s optional, free, and for adults only.
        </p>
        <ul>
          <li>
            <strong>Turn it on</strong> in <T>App settings</T> &rarr; <T>Body weight</T>, for each person 18 or
            older. Someone with their own login can&rsquo;t turn it on for themselves: the account owner, somebody
            they trust or a trainer does. The page is then in the account menu, under your name.
          </li>
          <li>
            <strong>Add a weight</strong> with <T>Add weight</T>. It opens at your last one, so it&rsquo;s usually
            a tap or two. There&rsquo;s one weight a day: tap a day in the list to change or remove it.{' '}
            <ChipGo short />
          </li>
          <li>
            <strong>Who can see it:</strong> you, and anyone who logs for you, such as the account owner or
            your trainer. The rest of the household can&rsquo;t, and connected AI apps can&rsquo;t read it.
          </li>
          <li>
            <strong>It changes nothing else.</strong> Records, volume and est. 1RM never use it, so a new weight
            can&rsquo;t change an old pull-up.
          </li>
          <li>
            <strong>Turning it off deletes the weights.</strong> Download them first with{' '}
            <T>Download as a spreadsheet</T> at the bottom of the page.
          </li>
        </ul>
        <p>
          Weights in a trainer&rsquo;s <a href="#coaching">check-ins</a> are separate and don&rsquo;t show here.
        </p>
      </Section>

      <Section id="settings" title="Settings">
        <p className="help-lede">
          Account menu &rarr; <T>App settings</T>. There isn&rsquo;t much here, on purpose: a short
          list, and tapping a setting opens its own page. On and off choices are switches.
        </p>
        <HelpTable
          head={['Setting', 'What it does']}
          rows={[
            ['Units', 'Sets lb or kg for sets you log from now on.'],
            [
              'Muscle highlighter',
              'Shows the muscles an exercise works shaded on a drawing of the body. Off by default; only the account owner can turn it on, for everyone on the account.',
            ],
            ['Offline mode', 'Pins the app offline on this device.'],
            ['Rest timer', 'An on/off switch per person, all on one screen.'],
            ['Voice cues', 'Says what\u2019s next aloud during timed routines. For this device only, and off to start.'],
            ['Plus and minus buttons', 'How far one tap of −/+ moves weight and time, per person.'],
            ['Suggested weights', 'Whether Log offers a little more after you hit a target, per person. A trainer decides it for each client.'],
            ['Your plates', 'The plates you own, for the drawing in How-to. Only the account owner can change it.'],
            ['Body weight', 'An optional, private page for what you weigh, per person. Adults only, and off to start.'],
            ['Trainer reminders', 'For a trainer’s client: turns off reminders and messages about new routines and programs.'],
            ...(isNativeApp() ? [['Apple Health', 'On iPhone, saves the workouts you finish to Apple Health.']] : []),
            ['Tags', 'Create and delete the tags you put on exercises and routines.'],
            ['Data', 'Export everything, import a file, and undo a past import.'],
          ]}
        />
        {isNativeApp() ? (
          <Note title="Saving workouts to Apple Health">
            <p>
              On an iPhone, <T>App settings</T> &rarr; <T>Apple Health</T> saves the workouts you finish from
              then on, with the time and length each has in <T>History</T>. It works with or without an Apple
              Watch, and a workout the Watch saved isn&rsquo;t saved twice. Health on an iPhone belongs to one
              person, so you choose whose workouts go there. They&rsquo;re saved while Huddle is open.
            </p>
            <p>
              Change a workout&rsquo;s time in Huddle and Health follows, unless the Watch saved it. Delete one in
              Huddle and it stays in Health until you delete it there. Workouts you add for a past day aren&rsquo;t saved. Huddle never
              reads your health data.
            </p>
          </Note>
        ) : null}
        <Note title="Changing units never rewrites your history">
          <p>
            Sets already logged keep the unit they were recorded in. Switching to kg won&rsquo;t
            reinterpret last year&rsquo;s numbers as kilos. It only affects what you enter next.
          </p>
        </Note>
        <h3 className="help-h3">Deleting your account</h3>
        <p>
          The <T>Profile</T> screen holds your account details, the list of people, and account
          deletion. Deleting an account is permanent, so export your data first. The
          confirmation dialog offers exactly that. It also asks you to type <T>DELETE</T> and to
          enter your password, so a device someone left signed in can&rsquo;t erase the household.
          {signInNames && (
            <>
              {' '}If you sign in with {signInNames} and have no password, you confirm with{' '}
              {signInNames} instead.
              {signInProviders.includes('apple') && (
                <>
                  {' '}With Apple connected you always confirm with Apple, because deleting also
                  disconnects Huddle from your Apple ID.
                </>
              )}
            </>
          )}
          {/* backend AccountDeletedEvent: every login with a way in is emailed. */}
          {' '}Afterward, everyone with a login to it gets an email saying it was deleted.
        </p>
        {/* backend EmailChangeService: a code to the NEW address, nothing changes until it is
            entered, the old address is told with a "This wasn't me" link that works for 7 days. */}
        <h3 className="help-h3">Changing your email or password</h3>
        <p>
          To sign in with a different email, tap <T>Change</T> beside your email on{' '}
          <T>Profile</T>. Enter the new address and your password, and Huddle emails a code to the new
          address; nothing changes until you enter it. You stay signed in on that device, while other
          devices and connected AI apps sign in again with the new address. Your old address gets an
          email about the change with a <T>This wasn&rsquo;t me</T> button, which for 7 days puts the
          old address back, sets a new password and signs out every device. Everyone on the account
          changes their own email; nobody can change somebody else&rsquo;s.
        </p>
        <p>
          To change your password, tap <T>Change</T> beside <T>Your password</T> there. Every other device is signed
          out. To reset a forgotten password, tap <T>Forgot password?</T> on the Sign in screen and Huddle emails you a code.
        </p>
        {signInNames && (
          <p>
            <T>Profile</T> &rarr; <T>Sign in with</T> lists the {signInNames} accounts that can sign
            in to your login, and connects or disconnects them. Disconnecting signs you out on every
            other device. A login created with {signInNames} has no password until you add one there
            with <T>Set a password</T>.
          </p>
        )}
      </Section>

      {/* ⚠️ THIS SECTION IS A PROMISE, NOT A DESCRIPTION.
          Three sentences here are load-bearing and are asserted in code elsewhere:
            "Their workouts stay"        -> MembershipInviteService.revoke deletes a membership,
                                            never a person and never training data.
            "You can't see or set their
             password"                   -> there is no CHANGE_ANY_PASSWORD permission, deliberately.
            "They can't change anyone
             else's workouts"            -> AccountRole never grants MEMBER WRITE_OTHER_PEOPLE,
                                            under any visibility setting.
          If any of those ever stops being true, this copy changes in the same commit. */}
      <Section id="logins" title="Giving someone their own login">
        <p className="help-lede">
          Everyone in the household can share one login and tap between people &mdash; that is the
          iPad-at-the-squat-rack setup, and it still works exactly as it always did. But an older
          kid with their own phone can have their own sign-in instead.
        </p>
        <p>
          <T>Profile</T> &rarr; <T>People</T>, tap their name, then <T>Enable login</T>. (Adding
          someone new? Put their email in when you add them.) You enter their email address and they
          get a link. If that address is new to Huddle they
          choose a password; if they already use Huddle they sign in with the password they
          already have, and this household is added to their account alongside their own. Until
          they accept, their row says <T>Invited</T>. This is a Plus feature.
        </p>
        <p>
          Either way, <strong>the invitation only does anything once they act on it</strong>. The
          link on its own is not a way into anybody&rsquo;s account &mdash; someone who already has
          a Huddle password still has to enter it &mdash; and you see the same <T>Invited</T> row
          whichever of the two it turns out to be.
        </p>

        <HelpTable
          head={['They can', 'They cannot']}
          rows={[
            ['Log their own workouts, on their own phone', "Change anyone else's workouts"],
            ['See everyone in the household', 'Add or remove people'],
            ['Add an exercise or tag to the shared list, or delete their own unused tag', 'Delete a shared exercise, or a tag someone else added or uses'],
            ['Rename an exercise they added, until someone else logs it', 'Rename one somebody else added'],
            ['Change their own name and color (Profile, under You) and their rest timer', 'Change the household name or units'],
            ['Change their own email and password', 'Import, export everything, or see billing'],
          ]}
        />

        {/* PlanFeature.MANAGER_ROLE / AccountRole.MANAGER. Each sentence below is enforced
            server-side: WRITE_OTHER_PEOPLE (logs for everyone), WRITE_ACCOUNT_OWNER withheld (not
            your workouts), REMOVE_PEOPLE and ASSIGN_ROLES withheld (owner only), and the four
            account-level permissions withheld. Change one, change this. */}
        <Note title="Trusted: another adult who logs for everyone">
          <p>
            Sharing the iPad with a partner? Tap their name under <T>People</T> and turn on{' '}
            <T>Trusted</T> (Plus); their row then shows it. They
            can then log, edit and delete workouts for <strong>everyone in the household except
            you</strong> &mdash; your own workouts and settings stay yours, and they see them
            read-only. They can also add people and fix names.
          </p>
          <p>
            Only you can make someone trusted or turn it off, remove a person and their history,
            remove a trusted login, or change billing and household settings. Turning it off takes
            effect straight away; their workouts are untouched either way.
          </p>
        </Note>

        <Note title="You can never see or set their password">
          <p>
            Not by design and not by accident &mdash; there is no screen anywhere in Huddle that
            lets one person set another&rsquo;s password. If they forget it they use{' '}
            <T>Forgot password</T>, exactly as you would. What you can do is send the invite again,
            unlock them if too many wrong tries locked them out, or remove their login.
          </p>
        </Note>

        <Note title="Removing a login keeps the person and everything they logged">
          <p>
            <T>Remove</T> takes away their ability to sign in. It does not delete them, their
            workouts, their history or their PRs &mdash; all of that stays in the household and you
            keep seeing it, exactly as before they had a login.
          </p>
          <p>
            If no other household or practice has their login and no invitation is waiting for them,
            we delete the login itself: its email address, password and Apple or Google sign-in. The
            person and their workouts still stay with you.
          </p>
          <p>
            Removing the <em>person</em> is different: that deletes their workouts for good, and their
            login goes with them.
          </p>
          <p>
            One thing to know: if their phone is offline when you remove them, anything they logged
            and haven&rsquo;t synced yet may never arrive. There is no way around that &mdash; their
            phone can&rsquo;t be reached. If it matters, wait until they&rsquo;re back on a
            connection.
          </p>
        </Note>

        <Note title="If a household goes back to Free">
          <p>
            Member logins pause. Nobody is deleted and nothing is lost &mdash; their workouts and
            everyone else&rsquo;s stay exactly where they are, and the household keeps working from
            the main login. Go back to Plus and their sign-in starts working again on its own.
          </p>
          <p>
            While their login is paused, a family member can still download their own workouts
            from the paused screen, and switch to any other household they belong to.
          </p>
        </Note>

        <Note title="Setting one up for a child">
          <p>
            A login needs an email address, which means a child&rsquo;s login involves collecting
            their email and a password from them. If they&rsquo;re under 13, set it up together with
            a parent or guardian and use an address one of you can reach. You stay in control
            either way: only you, or a trusted member you&rsquo;ve chosen, can create a login or
            remove one, and only you decide who is trusted.
          </p>
        </Note>
      </Section>

      {/* The other side of the login section above: that one is written for whoever hands a login
          out, and this one for whoever receives it.

          ⚠️ THE PASSWORD SENTENCE IS THE SAME SENTENCE the Profile screen, the invitation email
          and the privacy policy carry. It is a promise, not a description, and it is true because
          there is no CHANGE_ANY_PASSWORD permission and no screen anywhere that sets somebody
          else's password. If that ever changes, all four change in the same commit
          (.claude/rules/member-access.md). */}
      <Section id="visibility" title="What the account owner can see">
        <p className="help-lede">
          If somebody gave you a login on their account &mdash; a parent, or a trainer &mdash; this
          is exactly what they can and cannot do. It is short on purpose.
        </p>

        <HelpTable
          head={['', 'Them', 'You']}
          rows={[
            ['See your workouts, sets and PRs', 'Yes', 'Yes'],
            ['Add, edit or delete your workouts', 'Yes', 'Yes'],
            ['See other people on the account', 'Yes', 'Only if the account is set up that way'],
            ['Remove your login', 'Yes', 'No'],
            ['See or set your password', 'No', 'Yes — it is yours'],
            ['Export your full history', 'Yes', 'Yes, any time while you have a login, at no cost'],
          ]}
        />

        <Note title="They cannot see or set your password">
          <p>
            There is no screen anywhere in Huddle that lets one person set another&rsquo;s
            password &mdash; not the account owner, not us. If you forget it, you reset it
            yourself from the sign-in screen using your own email.
          </p>
          <p>
            They <em>can</em> clear a lockout if you have typed a wrong password too many times.
            That only lets you try again; it tells them nothing and lets them in as nobody.
          </p>
        </Note>

        <Note title="Your training data lives in their account">
          <p>
            That is worth knowing plainly: if they delete the account, your workouts go with it, and
            we cannot get them back. <strong>You can export your complete history to a CSV file at
            any time while you have a login, on any plan, without asking them.</strong> It is on the History screen.
          </p>
          <p>
            If your login is removed, your workouts stay in their account &mdash; removing a login
            does not delete a person or their training. If you aren&rsquo;t in any other household
            or practice, we delete your login too: its email address, password and Apple or Google
            sign-in. You can sign up again any time.
          </p>
        </Note>

        <Note title="Whether other people can see you">
          <p>
            On a family account, everyone on it can see everyone else. On a trainer&rsquo;s account
            it usually works the other way: each client sees only their own training, and only the
            trainer and their assistants see everyone. The account owner chooses which, for the
            whole account.
          </p>
        </Note>
      </Section>

      {/* Written for the TRAINER, unlike #visibility immediately above it, which is written for
          the person who receives a login. The two answer opposite halves of the same arrangement
          and deliberately overlap on the privacy claim -- a client reading one and a trainer
          reading the other must not come away with different accounts of who sees what. */}
      <Section id="coaching" title="Training clients">
        <p className="help-lede">
          On <strong>Huddle Pro</strong> an account is a practice rather than a household. Your
          clients each get their own login, they cannot see each other, and two screens exist
          that a family account never shows.
        </p>

        <HelpTable
          head={['', 'What it is for']}
          rows={[
            ['Clients', 'Everyone you train, sorted so whoever has gone quietest is at the top'],
            ['Check-ins', 'A weigh-in or a note about one client, on the day it happened'],
          ]}
        />

        <p>
          <T>Clients</T> and <T>Check-ins</T> are both in your account menu, under your name. A
          client sees <T>Check-ins</T> too &mdash; it is how they log a weigh-in &mdash; but never{' '}
          <T>Clients</T>.
        </p>

        <Note title="Assigning a routine is just copying it">
          <p>
            Build the routine on yourself, then use <T>Copy to&hellip;</T> and pick as many clients
            as you like. It lands on their Routines tab labeled <em>From you</em>, and from that
            moment it is <strong>their</strong> copy &mdash; changing yours afterwards does not
            change theirs, so a tweak you make for one client&rsquo;s knee stays made.
          </p>
          <p>
            Leave <T>Let them know</T> on and each client with their own login hears that a new
            routine is waiting. Copy several in a row and they hear about it once an hour at most.
          </p>
        </Note>

        {/* Targets on a routine (a weight and reps per exercise, shown on the client's log screen)
            are not in the routine builder until the feature is finished (RoutineBuilder.jsx carries a
            routine's targets through a save without showing them). Their table row and two paragraphs came out with them; restore them
            from git history when the fields come back. */}

        <Note title="Notes your client cannot see">
          <p>
            When you write a check-in about a client, <T>Keep this to myself</T> keeps it off their
            screen entirely. You and your assistants can read it. They see everything you leave unticked, plus their own entries. A
            client writing their own check-in has no such box &mdash; nobody hides something from
            themselves.
          </p>
          <p>
            Tags have no such box. A client sees the tags on their own routines and exercises, and never the
            rest of yours, so keep anything they shouldn&rsquo;t read in a check-in instead.
          </p>
        </Note>

        <Note title="Who has stopped showing up">
          <p>
            The <T>Clients</T> screen puts anyone who has <strong>never</strong> logged a workout at
            the very top, ahead of everyone who has simply been away a while. That is deliberate:
            the client who quietly never started is the one easiest to lose and hardest to notice.
          </p>
          <p>
            Tap the bell beside a client to send them a reminder. You see exactly what it says before
            it goes, and each client gets one a day at most, from you or an assistant. It arrives as a
            notification on their iPhone if they allow those, and as an email if not. A client
            without their own login has no bell: there is nowhere to send it. The row says when you
            last reminded them.
          </p>
          <p>
            A client can turn these off in their own <T>App settings</T> &rarr;{' '}
            <T>Trainer reminders</T>, which covers new routines and programs too. Their bell is then crossed out,
            and only they can turn it back on.
          </p>
        </Note>

        <Note title="Assistants">
          <p>
            An assistant can see and log for every client, exactly as you can, and runs the roster.
            They cannot touch billing, delete the account, change account settings, or export the
            whole practice in one go. If you need somebody to cover sessions, that is the role.
          </p>
          <p>
            An assistant who trains here too takes one of your client places, the same as anybody
            else you add. Your own training is the only one that doesn&rsquo;t.
          </p>
        </Note>

        <Note title="If a client leaves you">
          <p>
            Removing their login leaves their training in your account &mdash; you keep the record
            of the work you did together. <strong>Ask them to export their complete history before
            you remove their login</strong> (<T>History</T> &rarr; <T>&middot;&middot;&middot;</T> &rarr; <T>Export data</T>, free on any plan): once it is
            removed they can&rsquo;t sign in to get it, and if they have no other household or
            practice on Huddle, we delete the login itself: its email address, password and Apple or
            Google sign-in. Importing the file into an account of their own needs a paid plan on
            their side, which is worth telling them plainly rather than promising a free landing
            spot.
          </p>
        </Note>
      </Section>

      {/* ⚠️ The section id stays "plan". Section ids are API: HistoryWindowModal deep-links this
          one, and HelpTab.test.jsx pins the whole list as a literal precisely so a rename cannot
          pass by agreeing with itself. Only the title moved from "Free and Plus" to "Plans". */}
      <Section id="plan" title="Plans">
        <p className="help-lede">
          Free is free for good. Not a trial that runs out. Plus adds your whole history, the
          ability to bring old workouts in, a personal login for anyone who wants one, trusted
          logins that can log for everyone, and asking Claude, ChatGPT or Grok about your training (see{' '}
          <a href="#ai">Asking Claude, ChatGPT or Grok</a>). Pro is
          for personal trainers &mdash; it adds clients who can&rsquo;t see each other, assigned
          routines and a roster.
        </p>

        <HelpTable
          head={['', 'Free', 'Plus', 'Pro']}
          rows={[
            ['People in your household', 'Everyone', 'Everyone', 'You, plus the client places you pay for'],
            ['Workouts, sets and exercises', 'Unlimited', 'Unlimited', 'Unlimited'],
            ['Logging with no signal', 'Yes', 'Yes', 'Yes'],
            ['PRs, routines, programs, rest timer', 'Yes', 'Yes', 'Yes'],
            ['Export all your data', 'Yes', 'Yes', 'Yes'],
            ['History, PRs and trends', 'Last 90 days', 'Everything', 'Everything'],
            ['Import past workouts', 'No', 'Yes', 'Yes'],
            ['A personal login for each person', 'No', 'Yes', 'Yes'],
            ['Keep everyone\u2019s training private from each other', 'No', 'No', 'Yes'],
            ['A second adult or assistant who logs for everyone', 'No', 'Yes', 'Yes'],
            ['Ask Claude, ChatGPT or Grok about your training', 'No', 'Yes', 'Your own training'],
          ]}
        />

        <Note title="Pro is priced by how many clients you have">
          <p>
            Free and Plus have no seats &mdash; add as many people as your household has. Pro is
            different: you pay by how many <strong>clients</strong> you carry, in bands. Your own
            training is free; everyone else you add takes a place, assistants included.
          </p>
          <p>
            Going over your band never locks anyone out. It stops you adding the{' '}
            <em>next</em> client until you move up a band; everyone already there keeps working
            exactly as before.
          </p>
        </Note>

        <Note title="Nothing you log is ever deleted">
          <p>
            On Free, History, PRs and Trends <strong>show the last 90 days</strong>. Everything
            older is still saved &mdash; every set stays exactly where it was, and the moment you
            subscribe your whole history is on screen again. If you later cancel, you keep Plus until
            the period you paid for ends, and then those screens go back to 90 days.{' '}
            <strong>Your history never changes; only how much of it is on screen does.</strong>
          </p>
          <p>
            You don&rsquo;t have to keep track of this yourself. Whenever your full history holds
            more than History, PRs, Trends or a routine&rsquo;s own page is showing, that screen says so and tells you how many
            workouts. On History, PRs and Trends it is the line over the list, such as{' '}
            <T>22 earlier workouts</T>. Tap it for the details.
          </p>
        </Note>

        <h3 className="help-h3">Personal records still know the truth</h3>
        <p>
          A record is measured against <strong>everything you have ever logged</strong>, not just
          what Free can show. So on Free you won&rsquo;t be congratulated for beating a 90-day best
          that isn&rsquo;t really your best. If the app says it&rsquo;s a PR, it is one.
        </p>

        <h3 className="help-h3">Getting your data out is always free</h3>
        <p>
          Export works on both plans, always. Your workouts are yours, and taking them with you is
          not something you should ever have to pay for.
        </p>

        <h3 className="help-h3">Changing your plan</h3>
        {/* Two ways to pay, and a plan is managed where it was bought (docs/in-app-purchase-plan.md).
            Written for both at once rather than branched on the platform: someone reading this on
            the web may have bought in the app, and the other way round. */}
        <p>
          Your account menu &rarr; <T>Plan &amp; billing</T> shows what you&rsquo;re on.
        </p>
        <p>
          <strong>On the web,</strong> Plus is $3.99 a month or $29 a year. Payments are handled by
          Stripe, and Huddle never sees your card. <T>Manage billing</T> opens Stripe in a new tab to
          change a card, download receipts, switch between monthly and yearly, or cancel.
        </p>
        <p>
          <strong>In the iPhone and iPad app,</strong> you subscribe through the App Store with your
          Apple ID, at the price the App Store shows. <T>Manage subscription</T> opens Apple&rsquo;s
          own screen to switch plans, move between monthly and yearly, or cancel. Refunds come from
          Apple: <T>Request a refund</T> opens Apple&rsquo;s own request. <T>Restore purchases</T> brings back a subscription after you reinstall or move
          to a new device.
        </p>
        <p>
          A plan is changed where it was bought: a plan bought on the web is managed on the web, and
          one bought in the app is managed in the App Store. Your household is only ever billed in
          one place at a time.
        </p>
        <p>Changing your plan needs a connection.</p>
      </Section>

      <Section id="data" title="Import and export">
        <p className="help-lede">
          Your workouts are yours. They go out as an ordinary spreadsheet and come back in the same
          shape.
        </p>

        <h3 className="help-h3">Getting your data out</h3>
        <ul>
          <li><T>History</T> &rarr; <T>&middot;&middot;&middot;</T> &rarr; <T>Export data</T>: a CSV for the person you&rsquo;re viewing.</li>
          <li>
            <T>App settings</T> &rarr; <T>Export all data</T>: every person on the account, one
            file each, zipped together, with body weights in a file of their own.
          </li>
        </ul>
        <p>
          Both need a connection. <strong>Exporting is free on both plans</strong>. Getting
          your own data out is never something you have to pay for.
        </p>

        <h3 className="help-h3">Bringing data in</h3>
        <p>
          <T>App settings</T> &rarr; <T>Import data</T> takes a CSV or Excel file: one Huddle
          exported, or a spreadsheet you kept yourself. You choose whose workouts it is, and you see
          exactly what will be added before anything is saved. Importing is part of{' '}
          <T>Plus</T> (see <a href="#plan">Free and Plus</a>).
        </p>
        <p>Three columns are required:</p>
        <HelpTable
          head={['Column', "Why it's required"]}
          rows={[
            ['Exercise', "There's nothing to log the set against without it."],
            ['Date', 'Places the set in time.'],
            [
              'Reps or Duration (sec)',
              'One or the other, depending on whether the exercise is counted or held.',
            ],
          ]}
        />
        <p>
          Everything else is optional and falls back to a stated default: <strong>Weight</strong>{' '}
          becomes 0 (bodyweight; a column called <strong>Weight (lb)</strong> or <strong>Weight (kg)</strong> is read too), <strong>Unit</strong> becomes your account default,{' '}
          <strong>Time</strong> becomes midday, <strong>Session End</strong> becomes the time of the
          workout&rsquo;s last set, and without a <strong>Session Start</strong> column{' '}
          <strong>everything you did on one date is treated as one workout</strong>. Columns are
          matched by name, so their order in the file doesn&rsquo;t matter. The preview names any column Huddle
          doesn&rsquo;t know.
        </p>
        <p>
          <strong>Dates and times are in UTC</strong>, both ways: an export writes them in UTC, and an
          import reads them as UTC. That is what lets an export come back exactly as it left, on any
          device in any time zone. <strong>Date</strong> is when a set was saved: for the day of a workout you added or
          moved afterwards, go by <strong>Session Start</strong>. A file you made yourself in local time lands shifted by your time
          zone&rsquo;s offset, so a late-evening set can show on the next day.
        </p>
        <p>
          An export lists each exercise&rsquo;s muscles in <strong>Primary Muscles</strong> and{' '}
          <strong>Secondary Muscles</strong>. Importing uses them only for an exercise the file adds, so
          your own exercises keep their muscles when they move to another household. An exercise you
          already have keeps the muscles it has.
        </p>
        <p>
          <strong>Distance</strong> and <strong>Distance Unit</strong> (mi, km or m) are for cardio, and
          only count beside a duration. Without a unit, a distance is read as miles or kilometers to
          match your account.
        </p>
        <p>
          <strong>Warm-up</strong> says <strong>Yes</strong> on a set you marked as one. Leave it empty for any
          other set.
        </p>
        <p>
          <strong>Time Zone</strong> is where your device was when the workout started, such as
          America/New_York. Workouts from before Huddle kept it are blank. It doesn&rsquo;t change how the
          file&rsquo;s dates and times are read.
        </p>
        <p>
          Four columns carry what a timed routine saved: <strong>Time Taken (sec)</strong> for
          a step you counted in reps, <strong>Clock Timed</strong> for a hold a Countdown stopped, and{' '}
          <strong>Weight Not Recorded</strong> and <strong>Reps Not Recorded</strong> for a number left
          empty in the review. Importing brings them back, so a set saved without a weight still
          counts toward nothing rather than as bodyweight.
        </p>
        <p>
          Every default that actually got used is listed in the preview before you commit. You
          find out from the screen, not from a surprise in your history afterwards.
        </p>

        <Note title="Nothing here is a one-way door">
          <ul>
            <li>
              <strong>Re-importing the same file does nothing.</strong> Huddle compares each row
              against what you already have, so a second import of the same export has nothing to add.
            </li>
            <li>
              <strong>An import can be undone.</strong> <T>App settings</T> &rarr;{' '}
              <T>Recent imports</T> &rarr; <T>Undo</T> removes the workouts that file added and puts
              History back as it was. Exercises, tags and notes that came with it stay.
            </li>
          </ul>
        </Note>
      </Section>

      <Section id="ai" title="Asking Claude, ChatGPT or Grok">
        <p className="help-lede">
          With <T>Plus</T>, you can ask Claude, ChatGPT or Grok about your training: how a lift is going,
          what you set records in, what to do next. Only share what you allow. You choose whose
          training it can read, and it can never change anything.
        </p>

        <h3 className="help-h3">Connecting</h3>
        <ul>
          <li>
            In the AI app, add Huddle as a connector. Until Huddle is listed in Claude&rsquo;s and
            ChatGPT&rsquo;s directories, and always for Grok, add it by address: in{' '}
            <T>App settings</T> &rarr; <T>Connected AI apps</T>, <T>Set up</T> beside the app shows the
            steps and the address to copy.
          </li>
          <li>
            Sign in to Huddle when it asks, tick whose training the app can read, confirm
            you&rsquo;re 18 or older, and tap <T>Allow</T>. Only you are ticked to start.
          </li>
          <li>
            <strong>Claude:</strong> works on every Claude plan, including Free, which allows one custom
            connector. On a Claude Team or Enterprise plan, an owner adds it first.
          </li>
          <li>
            <strong>ChatGPT:</strong> add it on chatgpt.com in a browser, because ChatGPT&rsquo;s phone app
            can&rsquo;t add one yet. Custom connectors need a paid ChatGPT plan.
          </li>
          <li>
            <strong>Grok:</strong> add it on grok.com in a browser, under <T>Connectors</T>; it then
            works in Grok&rsquo;s phone app too. Connectors are on every Grok plan; on Grok Business or
            Enterprise, a team admin adds it first.
          </li>
        </ul>

        <h3 className="help-h3">Who you can share</h3>
        <p>
          The people you log workouts for. The account owner can share anyone, a trusted login
          anyone but the account owner, and anyone else only themselves. On Pro, an AI app reads only
          your own training. Anyone who is included sees it in their own <T>App settings</T>.
        </p>

        <h3 className="help-h3">Seeing and stopping it</h3>
        <p>
          <T>App settings</T> &rarr; <T>Connected AI apps</T> lists each connection, whose training
          it reads and how much it has been used. <T>Disconnect</T> ends it straight away. The
          account owner sees every connection in the household and can disconnect any of them.
          Changing your password ends your connections too. If the household leaves Plus, its
          connections pause, and they work again when Plus comes back.
        </p>
        <p>
          Huddle emails you whenever an AI app is connected to your login, saying which app and whose
          training it can read. If that wasn&rsquo;t you, reset your password with{' '}
          <T>Forgot password?</T> on the sign-in screen: that signs out every device and ends every AI
          connection made from your login.
        </p>

        <Note title="What the AI app does with it">
          <p>
            Claude, ChatGPT and Grok keep what they read under their own privacy policies. An AI can be
            wrong, and Huddle is a training log, not medical advice: check anything that matters with
            someone qualified, especially for children or an injury.
          </p>
        </Note>
      </Section>

      <Section id="offline" title="Losing the connection">
        <p className="help-lede">
          Basement gyms, thick walls, dead cellular. Huddle is built so that a bad signal is a normal
          condition rather than a failure.
        </p>
        <p>
          Everything you do in the middle of a workout is saved to your device first and synced
          afterwards, in order, without ever logging anything twice. Setup tasks (the ones you
          do sitting on the couch, not mid-set) wait for a connection and say so plainly.
        </p>

        <div className="help-split">
          <div>
            <div className="help-split-head"><ChipGo /></div>
            <ul>
              <li>Logging, editing and deleting sets</li>
              <li>Starting and ending a workout</li>
              <li>Notes on a workout</li>
              <li>Favoriting</li>
              <li>Adding, changing or removing a body weight</li>
              <li>Creating your own exercise</li>
              <li>Running and finishing a routine</li>
              <li>Reading History, PRs, Trends and routines</li>
              <li>Searching the exercise library</li>
            </ul>
          </div>
          <div>
            <div className="help-split-head"><ChipWait /></div>
            <ul>
              <li>Adding or editing a person</li>
              <li>Saving, copying or deleting a routine (one you&rsquo;re building waits on this device)</li>
              <li>Standing notes, tags and setup fields</li>
              <li>Renaming or deleting an exercise</li>
              <li>Changing units or the rest-timer setting</li>
              <li>Logging a past workout, changing a workout&rsquo;s times, or deleting one</li>
              <li>Playing an exercise&rsquo;s how-to video</li>
              <li>Seeing who else has a routine, for the first time on a device</li>
              <li>Import and export</li>
              <li>Changing your plan or managing billing</li>
              <li>Changing your email or password</li>
              <li>Deleting your account</li>
            </ul>
          </div>
        </div>

        <h3 className="help-h3">What you&rsquo;ll see</h3>
        <p>
          A bar at the top says you&rsquo;re offline and counts what&rsquo;s waiting to sync, such as{' '}
          <T>3 waiting</T>. Sets you log while offline appear in your list immediately
          and can be edited and deleted like any other; they aren&rsquo;t stuck behind a spinner. Your
          first workouts say <T>Not synced yet</T> on the other pages until they&rsquo;re sent. When the
          connection returns, everything sends in the order you did it.
        </p>
        <p>
          Tapping that count opens the full list, so you can check nothing you entered was lost. A
          change that genuinely can&rsquo;t be sent &mdash; a correction to a set you later deleted
          on another device, say &mdash; is marked <T>Couldn&rsquo;t sync</T> rather than sitting
          there looking like it&rsquo;s still trying. A slow or unreachable server never gets that
          mark: those keep retrying for as long as it takes, and they will send.
        </p>
        <p>
          Every row but the end of a workout has a <T>Discard</T>, and there&rsquo;s a <T>Clear all queued changes</T> at the
          bottom. You shouldn&rsquo;t need either &mdash; the queue sends on its own &mdash; but
          they&rsquo;re there so a change you no longer want, or one you believe is stuck, is never
          something you have to sign out to get rid of. Both ask before discarding anything, and what
          they discard is gone for good.
        </p>

        <h3 className="help-h3">When the signal is bad rather than absent</h3>
        <p>
          The worst case isn&rsquo;t no signal. It&rsquo;s a connection that claims to work and
          doesn&rsquo;t. After a few failed attempts Huddle notices and offers a <T>Go offline</T>{' '}
          button. Taking it stops the app fighting a dead connection and switches it into the same
          reliable save-locally mode.
        </p>
        <p>
          That choice sticks until you undo it, from the bar&rsquo;s <T>Go back online</T> or from{' '}
          <T>App settings</T> &rarr; <T>Offline mode</T>. Huddle checks the server is genuinely
          reachable before it starts syncing again. You can also turn it on ahead of time if you
          already know where you&rsquo;re heading.
        </p>

        <Note title="One thing that does lose data: signing out">
          <p>
            If you sign out while changes are still waiting to sync, those changes are discarded.
            A different household might sign in on this device next, so they can&rsquo;t be carried
            over. Huddle warns you and tells you how many are at stake. Get back in range and let it
            sync first.
          </p>
          <p>
            Being signed out automatically is different: that keeps your queued changes and sends them
            once you sign back in.
          </p>
        </Note>
      </Section>

      <Section id="trouble" title="Getting help">
        <h3 className="help-h3">Quick answers</h3>
        <HelpTable
          head={['Problem', 'Try this']}
          rows={[
            [
              'A set went to the wrong person',
              'Delete it from “This workout”, switch people, log it again.',
            ],
            [
              "An exercise isn't in the picker",
              "The picker shows only what you've favorited or logged. Search for it. The full library is behind the search box.",
            ],
            [
              'Yesterday’s workout is still in progress',
              'It closes itself eight hours after the last set. To close it now, tap “End workout”.',
            ],
            [
              'A PR looks wrong',
              'Records come from your logged sets. Find the bad set in History, fix or delete it, and the record follows.',
            ],
            [
              "A chart isn't saying what you expect",
              'Tap the ? on that chart. It explains what one mark actually represents.',
            ],
            [
              'A button is grayed out',
              "You're offline, and it's one of the setup actions that need a connection. It works again once you're back online.",
            ],
            [
              'Forgotten password',
              '“Forgot password” on the login screen emails you a reset code.',
            ],
            ...(signInNames
              ? [[
                  `“You already have a Huddle login for this email”`,
                  `Sign in with your password, then connect ${signInNames} in Profile. Huddle never links them on its own.`,
                ]]
              : []),
            [
              // Huddle emails the login whenever its password changes or a sign-in method is
              // connected or disconnected (backend SecurityNoticeEvent). Stated here because this
              // is where somebody looks when that email describes a change they did not make.
              'An email says your password or sign-in changed, and it wasn’t you',
              signInNames
                ? `Use “Forgot password” on the login screen, which signs out every device. If the email says ${signInNames} was connected, sign in and disconnect it in Profile → Sign in with first.`
                : 'Use “Forgot password” on the login screen. Resetting signs out every device.',
            ],
            [
              // The notice EmailChangeService sends the OLD address. Its button is the remedy; past
              // its 7 days, only support can help, which the email itself says.
              'An email says your Huddle email was changed, and it wasn’t you',
              'Tap “This wasn’t me: secure my account” in that email within 7 days. It puts your address back, sets a new password, removes any Apple or Google sign-in added since and signs out every device. After that, write to support@huddle.fitness.',
            ],
            [
              'Too many wrong passwords',
              'Sign-in locks for about 15 minutes. It lifts on its own, or use “Forgot password”, which gets you straight back in.',
            ],
            [
              'The app shows an error instead of loading',
              'Tap “Go to sign in” and sign back in. Nothing you logged is lost; it is saved on the device and syncs once you are back in. Afterward, Contact us can send along what went wrong automatically.',
            ],
          ]}
        />

        <h3 className="help-h3">Reporting something</h3>
        <p>
          Account menu &rarr; <T>Contact us</T>. The form shows you exactly what it sends along with
          your message: which screen you were on, whether you were online, whether anything was
          waiting to sync, and &mdash; if the app ever failed to start &mdash; what it recorded
          about that. So there are no surprises.
        </p>
        <p>
          You can write a report while offline; it&rsquo;s kept safely on your device, and you send it
          once you&rsquo;re back in range.
        </p>

        <h3 className="help-h3">Which version you have</h3>
        <p>
          This copy of Huddle is <strong>{APP_BUILD}</strong>. App settings shows the same under
          About, and Contact us sends it with your message, so mention it if you write to us
          another way.
        </p>
      </Section>

      {/* Open-source notices whose licence asks for them in every copy of the app. Here rather than
          beside the art they cover: the muscle sheet carried this one, and it was a line of legal
          small print on a screen opened mid-set (moved 2026-11-08). The MIT licence asks for the
          notice to travel with the software, not to sit next to the drawing; one place in the app
          that holds it satisfies that. Not a <Section>: section ids are API (see the Take-the-tour
          note above) and this is not one a link should point at. Collapsed, so it costs one line. */}
      <details className="help-credits">
        <summary>Open-source credits</summary>
        <h3 className="help-h3">Body diagrams</h3>
        <p>
          Body illustrations and muscle outlines: js-rich-body-highlighter 0.1.1. MIT License.
          Copyright (c) 2026 js-rich-body-highlighter contributors.
        </p>
        <p>
          Permission is hereby granted, free of charge, to any person obtaining a copy of this
          software and associated documentation files (the &ldquo;Software&rdquo;), to deal in the
          Software without restriction, including without limitation the rights to use, copy,
          modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
          permit persons to whom the Software is furnished to do so, subject to the following
          conditions: The above copyright notice and this permission notice shall be included in
          all copies or substantial portions of the Software.
        </p>
        <p>
          THE SOFTWARE IS PROVIDED &ldquo;AS IS&rdquo;, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
          IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A
          PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS
          BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT
          OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
          DEALINGS IN THE SOFTWARE.
        </p>
      </details>
      {/* The exercise drawings' credit, OUTSIDE the collapsed notices on purpose: RepDB's free-tier
          licence (most of the drawings in search are theirs) asks for a VISIBLE link reading
          "Exercise data by RepDB (repdb.co)" on an about or credits screen. Inside the closed
          <details> it was neither visible nor reachable (session-bar.spec.ts clicks the page's last
          control). Keep the exact text and the link; HelpTab.test.jsx pins both. */}
      <p className="help-credits">
        Most exercise drawings in search:{' '}
        <a {...externalLinkProps('https://repdb.co')}>Exercise data by RepDB (repdb.co)</a>, recolored
        for Huddle. The rest were drawn for Huddle to match.
      </p>
    </div>
    </HelpFoldContext.Provider>
  );
}

// --- pieces -----------------------------------------------------------------

// Below this width the contents list is three columns of links stacked into one, and it costs
// ~655px -- pushing the first actual section to y=1430 on an 844px phone, i.e. nearly two screens
// of table of contents before a word of content. So it collapses on a phone and stays open on a
// tablet or desktop, where three columns fit and hiding it would only add a tap.
const WIDE = '(min-width: 880px)';

// jsdom implements no matchMedia, and the summary is display:none at >=880px anyway -- so the
// honest fallback is "open". An expanded contents is never broken, only tall; a collapsed one with
// its toggle hidden would be unreachable. Same defensive shape as the scrollIntoView guards
// elsewhere in the app.
function startsOpen() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia(WIDE).matches;
}

function Contents() {
  const [open, setOpen] = useState(startsOpen);

  // Follow the viewport across a rotation or a resize, rather than freezing whatever was true at
  // mount. Turning an iPad to landscape crosses this breakpoint.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia(WIDE);
    const apply = (e) => setOpen(e.matches);
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  const groups = [];
  for (const section of SECTIONS) {
    const last = groups[groups.length - 1];
    if (last && last.name === section.group) last.items.push(section);
    else groups.push({ name: section.group, items: [section] });
  }

  return (
    // `open` is controlled, so onToggle has to mirror the browser's own native toggle back into
    // state or the next media change would fight whatever the person last tapped.
    <details id="contents" className="help-contents-wrap" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="help-contents-summary pressable">Jump to a section</summary>
      <nav className="help-contents" aria-label="Handbook contents">
        {groups.map((group) => (
          <div key={group.name} className="help-contents-group">
            <div className="help-contents-label">{group.name}</div>
            {group.items.map((section) => (
              <a key={section.id} href={`#${section.id}`} className="help-contents-link pressable">
                {section.title}
              </a>
            ))}
          </div>
        ))}
      </nav>
    </details>
  );
}

function Section({ id, title, children }) {
  const { openId, toggle, matches } = useContext(HelpFoldContext);
  const searching = matches !== null;
  // While searching, every matching section is open and the rest are hidden (still in the DOM, so
  // the next search can read them); otherwise only the one tapped open.
  const place = searching ? matches.indexOf(id) : -1;
  const open = searching ? place >= 0 : openId === id;
  return (
    <section
      id={id}
      className={['help-section', open && 'is-open'].filter(Boolean).join(' ')}
      aria-labelledby={`${id}-heading`}
      hidden={searching && place < 0}
      style={place >= 0 ? { order: place + 1 } : undefined}
    >
      <h2 id={`${id}-heading`} className="help-h2">
        <button
          type="button"
          className="help-fold pressable"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          onClick={() => toggle(id)}
          disabled={searching}
        >
          <span>{title}</span>
          <IconChevronDown size={20} />
        </button>
      </h2>
      <div id={`${id}-body`} className="help-section-body" hidden={!open}>
      {children}
      {/* The way back, and deliberately not a floating "back to top" pill: that would be a second
          position:fixed bottom element, and SessionBar already owns that space -- see
          .claude/rules/frontend-core.md, "one box, never a stack of fixed siblings". It also
          stands in for in-page search, which the installed PWA has no browser Find to fall back
          on (the manifest declares display:standalone). Section titles here are intent-shaped
          rather than keyword-shaped, so browsing back to the list beats querying it. */}
      <a href="#contents" className="help-back pressable">
        &uarr; Contents
      </a>
      </div>
    </section>
  );
}

function Orient({ label, text }) {
  return (
    <div className="help-orient-cell">
      <div className="help-orient-label">{label}</div>
      <div>{text}</div>
    </div>
  );
}

function Note({ title, children }) {
  return (
    <div className="help-note">
      <div className="help-note-title">{title}</div>
      {children}
    </div>
  );
}

// The app's vocabulary, set apart from the prose around it so a control's name reads as a control.
function T({ children }) {
  return <span className="help-term">{children}</span>;
}

// Anchor navigation inside this one page -- a plain href, not a router Link: there is no route
// change here, only a hash, and letting the browser own it keeps back/forward behaving normally.
function Jump({ to, children }) {
  return (
    <a href={`#${to}`} className="help-inline-link">
      {children}
    </a>
  );
}

// `short` is for table cells, where the column header already says "Offline?" and the full
// sentence would wrap every row.
// Programs, for every household since 2.6. Still behind its key (EARLY_ACCESS.PROGRAMS), which goes away with the feature
// if it is ever turned off, and which keeps this out of what AI apps are told (helpExport.test.jsx has no household).
function ProgramsHelp() {
  return (
    <>
      <h3 className="help-h3">Programs</h3>
      <p>
        A program is routines over several weeks, in order. On the <T>Routines</T> tab pick{' '}
        <T>Programs</T>, then tap <T>+</T>. Name it, set its <T>Length</T> in weeks, and tap <T>Add routines</T> under a week to
        choose that week&rsquo;s. Once Week 1 is ready, one button duplicates it into the empty weeks, and you can still change each. Drag
        a routine by its handle to move it, onto another week too. <ChipWait />
      </p>
      <p>
        A program keeps its own copy of every routine in it. Tap a routine there and then <T>Edit</T> to change it in every week
        of that program; the one on your <T>Routines</T> tab stays as it is. Changing that one, or deleting it, leaves the program
        alone. What you log is one history either way: each time you do it in the program counts on the one on your{' '}
        <T>Routines</T> tab too, and still does once the program is deleted.
      </p>
      <p>
        Tap a week&rsquo;s name to call it something, such as &ldquo;Easy week&rdquo;, give it a short note, or move, duplicate or remove
        it. In a long program note, what you write after an empty line waits behind <T>More</T>. To go lighter or heavier in one week
        only, tap a routine there and then <T>Targets for week 4</T>. Exercises you leave alone keep the routine&rsquo;s usual targets, and other weeks don&rsquo;t change. Whoever else does the program
        sees that week&rsquo;s sets and reps too, never your weights.
      </p>
      <p>
        <T>Start program</T> asks who&rsquo;s doing it and which week to start at. Everyone keeps their own place.{' '}
        <strong>Training days</strong> are optional: with them, Huddle says which day the next workout falls on and about when
        you&rsquo;ll finish. Nothing is ever late. Miss a day and the workout moves to your next one, so &ldquo;Week 2&rdquo;
        can take longer than a week.
      </p>
      <p>
        On Huddle Pro, where your clients can&rsquo;t see each other, tick the clients it is for: each gets their own copy, from
        you, with the sets and reps and not your weights. Change one client&rsquo;s and the others stay as they are. Leave{' '}
        <T>Let them know</T> on and each client with their own login hears that it is ready. An assistant does the same from your
        own program&rsquo;s page, with <T>Start for clients</T>.
      </p>
      <p>
        Your next workout is the first card on the <T>Log</T> tab, and <T>Start</T> works on any day. It counts once
        you&rsquo;ve logged something in it. On the program&rsquo;s page, tap a workout to do it early, <T>Mark as done</T>,{' '}
        <T>Skip it</T>, or <T>Swap for another routine</T>, just this time or every time. <T>&#8943;</T> holds{' '}
        <T>Repeat week</T>, <T>Go to another week</T> and <T>Start over</T>. What you logged stays in History whatever you
        do there. <ChipGo />
      </p>
      <p>
        You do one program at a time. Starting another, or <T>Stop this program</T>, keeps your place in case you come back.
        A routine that is your next workout counts wherever you start it, from your <T>Routines</T> tab or by asking Siri. At any other time
        it&rsquo;s an ordinary workout. Doing one together counts for everyone who has started the program. Somebody who missed the one
        before it still has that one next.
      </p>
      <p>
        <strong>How it&rsquo;s going:</strong> tap a workout you&rsquo;ve finished to see the sets you did that day. Once you&rsquo;ve done an exercise twice in the program, the program&rsquo;s page lists it under{' '}
        <T>Since week 1</T>: your best set the first time against your best since, so an easy week never looks like a step
        back. Only the program&rsquo;s own workouts count. <T>Trends</T> has the program under its chart, and{' '}
        <T>History</T> names the program and the week under each workout&rsquo;s routine, as they were that day. Workouts
        from before this was added don&rsquo;t say. <ChipGo />
      </p>
      <p>
        <strong>At the end:</strong> after the last workout a page shows the whole program: how many workouts and weeks, the time
        it took, and the weight you started and finished with. <T>Do it again</T> starts it over from week 1. <ChipGo />
      </p>
      <p>
        <T>Edit</T> and <T>Share</T> are on the program&rsquo;s page, and <T>Delete</T> is behind its <T>&#8943;</T>. Its routines go
        with it; the ones on your <T>Routines</T> tab stay. <ChipWait />
      </p>
      {/* App-only copy: the device holds the reminders itself, and a browser can't (ProgramReminders.jsx). */}
      {isNativeApp() ? (
        <p>
          <strong>Reminders:</strong> on the program&rsquo;s page tap <T>&#8943;</T> &rarr; <T>Training days</T>, turn on{' '}
          <T>Remind me</T> and pick a time. They&rsquo;re off until you do, and only for the device you turn them on. Each
          names your next workout as this device last knew it. After two weeks without opening Huddle, they stop.
        </p>
      ) : null}
      <p>
        <T>Share</T> makes a link, as for a routine. Whoever opens it sees every week and every routine, and{' '}
        <T>Start this program</T> makes their own copy with its routines inside it. Your weights, dates and photos are never
        in it. If the original changes, the copy&rsquo;s page says so and nothing changes until they tap{' '}
        <T>See what changed</T> and update: what they&rsquo;ve done stays done. <ChipWait />
      </p>
    </>
  );
}

function ChipGo({ short = false }) {
  return <span className="help-chip help-chip-go">{short ? 'Yes' : 'Works offline'}</span>;
}

function ChipWait({ short = false }) {
  return <span className="help-chip help-chip-wait">{short ? 'No' : 'Needs a connection'}</span>;
}

function HelpTable({ head, rows }) {
  return (
    <div className="help-table-wrap">
      <table className="help-table">
        <thead>
          <tr>
            {head.map((cell) => (
              <th key={cell}>{cell}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={String(row[0])}>
              {/* Index keys are correct here: a row's cells are a fixed-length tuple that is
                  never reordered, inserted into, or filtered. */}
              {row.map((cell, i) => (
                <td key={i}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

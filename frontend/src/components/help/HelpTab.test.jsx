import { act, fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import HelpTab from './HelpTab';
import { EXERCISE_METRICS } from '../trends/exerciseMetrics';
import { WEEKLY_METRICS } from '../trends/weeklyMetrics';
import { DEFAULT_REST_TARGET_SECONDS, REST_CEILING_SECONDS } from '../../utils/restTarget';
import { useUI } from '../../context/UIContext';

// "Take the tour" is the only thing on this page that reaches into UIContext -- mocked rather
// than wrapped in the real provider, matching the convention every other component test here
// uses (see AddPersonModal.test.jsx).
vi.mock('../../context/UIContext', () => ({ useUI: vi.fn() }));
// The install section reads the App Store listing from /me's client config (HelpTab.native.test.jsx
// covers both answers); nothing else on the page reaches into AuthContext.
const authState = vi.hoisted(() => ({ value: { client: null } }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => authState.value }));

// Sections are folded (Duet loop 5, N18), and a closed one's body is hidden: a test reading a
// section's headings opens it from the address, as a deep link does.
function renderHelp(hash = '') {
  return render(
    <MemoryRouter initialEntries={[`/app/help${hash}`]}>
      <HelpTab />
    </MemoryRouter>,
  );
}

// Every anchor something else in the app may deep-link to (/app/help#<id>). Renaming one of these
// silently breaks that link, so the list is pinned here rather than derived from the component --
// deriving it would make the test agree with any rename, which is the opposite of the point.
const SECTION_IDS = [
  'setup',
  'people',
  'logging',
  'rest',
  'time',
  'own',
  'routines',
  'history',
  'prs',
  'trends',
  'family',
  'personal',
  'body-weight',
  'settings',
  'logins',
  'visibility',
    'coaching',
  'plan',
  'data',
  'ai',
  'offline',
  'trouble',
];

describe('HelpTab', () => {
  beforeEach(() => {
    useUI.mockReturnValue({ startTour: vi.fn() });
  });

  // JSX drops a line break between text and a tag on the next line, so "or\n<T>Cancel</T>" renders
  // "orCancel". The handbook shipped three of those ("orCancel", "useForgot password",
  // "neverClients"). Scans the page as a reader sees it: a lowercase letter running straight into
  // a capital is a missing space, unless it is one of the real words below.
  it('has no words run together where a line break swallowed the space', () => {
    const { container } = renderHelp();
    // Only INLINE neighbours can glue: a heading beside a paragraph is laid out on its own line.
    const INLINE = new Set(['SPAN', 'STRONG', 'EM', 'B', 'I', 'A', 'CODE', 'KBD', 'SMALL', 'MARK']);
    const glued = [];
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_ELEMENT);
    for (let el = walker.nextNode(); el; el = walker.nextNode()) {
      if (!INLINE.has(el.tagName)) continue;
      const before = el.previousSibling;
      const after = el.nextSibling;
      const text = el.textContent;
      if (before?.nodeType === Node.TEXT_NODE && /[A-Za-z]$/.test(before.textContent) && /^[A-Za-z]/.test(text)) {
        glued.push(`${before.textContent.slice(-12)}|${text.slice(0, 12)}`);
      }
      if (after?.nodeType === Node.TEXT_NODE && /[A-Za-z]$/.test(text) && /^[A-Za-z]/.test(after.textContent)) {
        glued.push(`${text.slice(-12)}|${after.textContent.slice(0, 12)}`);
      }
    }
    expect(glued).toEqual([]);
  });

  it('offers "Take the tour", which replays the onboarding tour', () => {
    const startTour = vi.fn();
    useUI.mockReturnValue({ startTour });
    renderHelp();

    fireEvent.click(screen.getByRole('button', { name: 'Take the tour' }));

    expect(startTour).toHaveBeenCalledTimes(1);
  });

  // A hand-typed or truncated link (/app/help#%E0) made decodeURIComponent throw in the deep-link
  // effect, so the handbook went to the tab's error screen instead of opening at the top.
  it('opens, at the top, for a deep link with a malformed escape', () => {
    const original = Element.prototype.scrollIntoView;
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      render(
        <MemoryRouter initialEntries={['/app/help#%E0']}>
          <HelpTab />
        </MemoryRouter>,
      );
      expect(screen.getByRole('heading', { level: 1, name: 'Huddle Handbook' })).toBeInTheDocument();
      expect(scrollIntoView).not.toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('renders every section at its published anchor', () => {
    const { container } = renderHelp();
    for (const id of SECTION_IDS) {
      expect(container.querySelector(`#${id}`), `missing section #${id}`).toBeTruthy();
    }
  });

  it('lists every section in the contents, so nothing is reachable only by scrolling', () => {
    const { container } = renderHelp();
    for (const id of SECTION_IDS) {
      expect(container.querySelector(`a[href="#${id}"]`), `#${id} missing from contents`).toBeTruthy();
    }
  });

  // The anti-drift guarantee. The handbook must READ the metric tables rather than restate them,
  // so the in-app "?" (ChartHelp) and this page cannot disagree about what a mark means. Pasting
  // the prose in would pass a hand-written assertion on one sentence; asserting across the whole
  // table is what actually fails when someone adds a sixth metric and forgets this page.
  it('describes every exercise metric using the same copy ChartHelp renders', () => {
    renderHelp();
    for (const metric of Object.values(EXERCISE_METRICS)) {
      expect(screen.getByText(metric.dotMeaning), `no copy for ${metric.label}`).toBeInTheDocument();
    }
  });

  it('describes every weekly metric using the same copy ChartHelp renders', () => {
    renderHelp();
    for (const metric of Object.values(WEEKLY_METRICS)) {
      expect(screen.getByText(metric.barMeaning), `no copy for ${metric.label}`).toBeInTheDocument();
    }
  });

  // Same idea for the two rest-timer numbers: they are stated as fact to the user, and they live
  // in restTarget.js. Reading them means changing the constant updates the sentence.
  it('quotes the rest-timer target and ceiling from restTarget.js, not from memory', () => {
    renderHelp();
    expect(screen.getByText(new RegExp(`${DEFAULT_REST_TARGET_SECONDS}-second target`))).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`${REST_CEILING_SECONDS / 60} minutes`))).toBeInTheDocument();
  });

  it('ends every section with a way back to the contents', () => {
    const { container } = renderHelp();
    // The installed PWA has no browser Find, and a floating back-to-top pill is ruled out by the
    // one-fixed-bottom-box rule -- so this link is the only way back from the foot of a section.
    const backLinks = container.querySelectorAll('a[href="#contents"]');
    expect(backLinks).toHaveLength(SECTION_IDS.length);
    expect(container.querySelector('#contents')).toBeTruthy();
  });

  it('falls open when matchMedia is unavailable, so the list can never be stranded closed', () => {
    // jsdom implements no matchMedia, which is exactly the environment the guard in Contents()
    // exists for. Degrading to "closed" here would hide the list behind a summary that is
    // display:none at >=880px -- unreachable. Remove the typeof guard and this throws.
    expect(window.matchMedia).toBeUndefined();
    const { container } = renderHelp();
    expect(container.querySelector('#contents').open).toBe(true);
  });

  it('states the Epley formula, which no constant can supply', () => {
    renderHelp();
    // Deliberately asserted as a literal: the formula is prose the codebase cannot hand us, so it
    // is exactly the kind of claim `.claude/rules/user-facing-help.md` exists to keep honest.
    expect(screen.getByText(/estimated 1RM = weight/)).toBeInTheDocument();
  });

  // The body diagrams' MIT licence asks for its notice in every copy of the app. It used to sit in
  // the muscle sheet; this page is now the one place that carries it, so deleting it here would
  // leave the app shipping the art without its licence.
  it('carries the body art licence notice', () => {
    renderHelp();
    expect(screen.getByText('Open-source credits')).toBeInTheDocument();
    expect(screen.getByText(/js-rich-body-highlighter 0\.1\.1\. MIT License\./)).toBeInTheDocument();
    expect(screen.getByText(/Permission is hereby granted, free of charge/)).toBeInTheDocument();
  });

  // RepDB's free-tier licence, for the exercise drawings in search: a VISIBLE link reading exactly
  // this, to repdb.co, on an about or credits screen -- so never inside the collapsed notices.
  it('credits RepDB for the exercise drawings, as a visible link', () => {
    renderHelp();
    const link = screen.getByRole('link', { name: 'Exercise data by RepDB (repdb.co)' });
    expect(link.getAttribute('href')).toBe('https://repdb.co');
    expect(link.closest('details')).toBeNull();
  });
});

// Huddle 2.0 released family and timed routines to everyone, so every handbook explains them,
// and so does the export the AI connector serves (helpExport.test.jsx renders with no account).
describe('HelpTab family routines', () => {
  beforeEach(() => useUI.mockReturnValue({ startTour: vi.fn() }));

  it('explains Family to every household, with no early-access label', () => {
    authState.value = { client: null, account: {} };
    renderHelp('#routines');
    expect(screen.getByRole('heading', { name: 'Family routines' })).toBeInTheDocument();
    expect(screen.getByText(/can start it, but not change it/)).toBeInTheDocument();
    // Phase 2b: starting one asks who is doing it.
    expect(screen.getByText(/lists everyone\s+you can log for/)).toBeInTheDocument();
    expect(screen.queryByText(/early access/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/trying .* early/i)).not.toBeInTheDocument();
    authState.value = { client: null };
  });
});

// Phase 3: timed routines, the same way.
describe('HelpTab timed routines', () => {
  beforeEach(() => useUI.mockReturnValue({ startTour: vi.fn() }));

  it("explains the step settings, everyone's own targets and the player to every household", () => {
    authState.value = { client: null };
    renderHelp('#routines');
    expect(screen.getByRole('heading', { name: 'Timed routines' })).toBeInTheDocument();
    expect(screen.getByText(/There is no rest after the last step/)).toBeInTheDocument();
    expect(screen.getByText(/you see the ones planned in the routine, or a dash\s+where none are, and never anyone else.s weight/)).toBeInTheDocument();
    expect(screen.getByText(/one clock runs for everyone/)).toBeInTheDocument();
    expect(screen.getByText(/keeps going in the mini player at the bottom of every\s+tab/)).toBeInTheDocument();
    expect(screen.getByText(/Countdown you skipped, or any step left in its first 5 seconds, counts as skipped/)).toBeInTheDocument();
    expect(screen.getByText(/it skips the step and its rest, straight to the next\s+exercise/)).toBeInTheDocument();
  });

  // Phase 5: the review.
  it('explains the review, what a saved routine counts for, and that it never lands in today', () => {
    authState.value = { client: null };
    renderHelp();
    expect(screen.getByText(/also starts your workout/)).toBeInTheDocument();
    expect(screen.getByText(/and is never logged\s+twice/)).toBeInTheDocument();
    expect(screen.getByText(/counts as held for all of it, longest time included/)).toBeInTheDocument();
    expect(screen.getByText(/never today.s/)).toBeInTheDocument();
    authState.value = { client: null };
  });
});

// Duet loop 5 (N18, round 2): the sections fold, so a deep link has to OPEN its section, not just
// scroll -- including a router link followed while Help is already on screen (a chart's "?" sheet
// linking to /app/help#trends), which mounts nothing new.
describe('HelpTab programs', () => {
  it('explains them only to a household that has them, and reminders only in the app', () => {
    authState.value = { client: null, account: {} };
    const { unmount } = renderHelp();
    expect(screen.queryByRole('heading', { name: 'Programs' })).toBeNull();
    unmount();
    authState.value = { client: null, account: { earlyAccess: ['programs'] } };
    renderHelp();
    expect(screen.getByRole('heading', { name: 'Programs', hidden: true })).toBeInTheDocument();
    expect(screen.queryByText('Reminders:')).toBeNull();
  });
});

describe('HelpTab deep links open their section', () => {
  beforeEach(() => {
    useUI.mockReturnValue({ startTour: vi.fn() });
    authState.value = { client: null };
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('opens the section the address names on arrival, and only that one', () => {
    renderHelp('#trends');
    expect(screen.getByRole('button', { name: 'Trends' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Routines' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens a section when a router link changes the address while Help is open', async () => {
    render(
      <MemoryRouter initialEntries={['/app/help']}>
        <Link to="/app/help#trends">Go to trends help</Link>
        <HelpTab />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Trends' })).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(screen.getByRole('link', { name: 'Go to trends help' }));
    expect(screen.getByRole('button', { name: 'Trends' })).toHaveAttribute('aria-expanded', 'true');
  });
});

// "delete account" opened nine chapters, Routines first, with the sentence 29 screens down; "kilograms" found nothing.
it.each([
  ['delete account', 'settings', /^Deleting your account$/],
  ['how do I change my password', 'settings', /^Changing your email or password$/],
  ['undo import', 'data', /^An import can be undone/],
  ['kilograms', 'logging', /\bkg\b/],
])('puts the chapter that is about "%s" first, and goes to its line', (words, chapter, line) => {
  vi.useFakeTimers();
  const went = vi.fn();
  Element.prototype.scrollIntoView = function scrolled() { went(this.textContent); };
  try {
    renderHelp();
    fireEvent.change(screen.getByPlaceholderText('Search the handbook'), { target: { value: words } });
    expect(document.getElementById(chapter)).toHaveStyle({ order: 1 });
    expect(went).not.toHaveBeenCalled(); // not while they are still typing
    act(() => vi.advanceTimersByTime(1000));
    expect(went).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(line));
  } finally {
    delete Element.prototype.scrollIntoView;
    vi.useRealTimers();
  }
});

it('brings the search box back once a search is erased, letter by letter as well as by its ×', () => {
  const went = vi.fn();
  Element.prototype.scrollIntoView = function scrolled() { went(this.className); };
  try {
    renderHelp();
    const box = screen.getByPlaceholderText('Search the handbook');
    fireEvent.change(box, { target: { value: 'plates' } });
    fireEvent.change(box, { target: { value: '' } });
    expect(went).toHaveBeenCalledExactlyOnceWith('help-search');
  } finally {
    delete Element.prototype.scrollIntoView;
  }
});

it('finds a section by its words in any order', () => {
  renderHelp();
  fireEvent.change(screen.getByPlaceholderText('Search the handbook'), { target: { value: 'bar slim' } });
  expect(screen.getByRole('status')).toHaveTextContent(/mentions? it/);
  fireEvent.change(screen.getByPlaceholderText('Search the handbook'), { target: { value: 'slim xylophone' } });
  expect(screen.getByRole('status')).toHaveTextContent('Nothing in the handbook mentions that.');
});

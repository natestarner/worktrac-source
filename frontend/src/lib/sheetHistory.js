import { UNSAFE_createBrowserHistory as createBrowserHistory } from 'react-router-dom';

// Back closes what is open on top of a page before it leaves the page (Nate, 2026-12-30). Every sheet, dialog and
// celebration does it through hooks/useBackCloses.js; this is the browser history underneath, and the one the
// app's router runs on (shared/HuddleRouter.jsx).
//
// While something is open there is one extra entry on top of the page's own, a "step", with the page's address and
// state. Back lands on the page's entry, and that closes the top one instead of navigating. React Router never hears
// about steps. The rest is so that nobody else has to know about them either:
//   - closed any other way (the X, Save), the step is taken off again;
//   - a navigation from inside a sheet takes the step's place, so Back from there is the page;
//   - a replace from inside a sheet (keeping the page's place, for one) reaches the page's own entry later, when it
//     is landed on: a browser can't write to an entry it isn't on;
//   - `navigate(-1)` from inside a sheet goes back from the page, not from the step.
//
// `state.step` on an entry is `{ over }`: the key of the page's entry as it was when the step was made.
// The step has the page's own `idx` (React Router's number for an entry), so useGoBack reads it right.

const KEPT = 'huddle-page-under-sheet'; // sessionStorage: what a page's entry still has to be told, by idx
// A go() the browser never answered: what waited for it goes ahead. Long, because a busy iPhone can be slow, and what
// goes ahead too early is undone when the answer does come.
const LANDS_WITHIN_MS = 5000;
const CLOSES_WITHIN_MS = 100; // a sheet that stayed open after Back: it asks something first, or can't be closed now

const withoutStep = ({ step: _step, ...state }) => state;

function readKept(storage) {
  try {
    return JSON.parse(storage.getItem(KEPT)) ?? {};
  } catch {
    return {};
  }
}

function writeKept(storage, kept) {
  try {
    storage.setItem(KEPT, JSON.stringify(kept));
  } catch {
    // Full or blocked: that page opens at its top on the way back.
  }
}

export function createSheetHistory(window = globalThis.window) {
  const browser = window.history;
  const inner = createBrowserHistory({ window, v5Compat: true });
  const open = []; // what Back closes, the top one last
  let last = browser.state; // the entry we are on
  let lastUrl = window.location.href;
  let leaving = null; // taking the step off: { waiting: calls made meanwhile, scroll, timer }
  let passing = false; // off a step that nothing is open for
  let going = null; // a timer, while a go() somebody asked for is on its way
  // ⚠️ A step back asked for and not answered yet, however long ago. Never ask again meanwhile: a slow browser
  // answers both, and the second one leaves the page (Nate, 2026-12-31: thrown out of a new routine). If it never
  // answers at all, the step stays, and costs one Back that does nothing.
  let asked = false;
  let checking = false;
  let reportAs = null;
  let stepScroll = 0; // where the page was when the step was made, which the browser puts back on the way to it

  // The browser takes no go() from a page it is still loading: HuddleRouter checks again once it has.
  const loaded = () => window.document.readyState === 'complete';
  const onStep = () => browser.state?.step != null;

  function moved() {
    last = browser.state;
    lastUrl = window.location.href;
  }

  // One step while anything is open, none otherwise. After the current event: one sheet closing as another opens
  // changes nothing.
  function check() {
    if (checking) return;
    checking = true;
    queueMicrotask(() => {
      checking = false;
      if (leaving || passing || going) return;
      const closes = open.some((entry) => entry.close.current);
      if (closes && !onStep()) {
        stepScroll = window.scrollY;
        browser.pushState({ ...browser.state, step: { over: browser.state?.key ?? null } }, '');
        moved();
      } else if (!closes && onStep() && !asked && loaded()) {
        asked = true;
        leaving = { waiting: [], scroll: window.scrollY, timer: setTimeout(left, LANDS_WITHIN_MS) };
        browser.go(-1);
      }
    });
  }

  function left() {
    const { waiting, scroll, timer } = leaving;
    clearTimeout(timer);
    leaving = null;
    // What closed the sheet may have scrolled the page. The browser puts its own place back over that.
    if (scroll !== stepScroll) {
      window.requestAnimationFrame(() => {
        if (window.scrollY === stepScroll) window.scrollTo(0, scroll);
      });
    }
    waiting.forEach((call) => call());
    check();
  }

  // The page's entry, told what was replaced while a step was over it.
  function tellPage(state, url) {
    browser.replaceState(state, '', url);
  }

  function onPopState(event) {
    clearTimeout(going);
    going = null;
    const answer = asked;
    asked = false;
    const from = last;
    const fromUrl = lastUrl;
    const state = browser.state;

    if (state?.step) {
      // Forward onto the step of a sheet closed since. There is nothing there.
      event.stopImmediatePropagation();
      if (from?.step) return;
      passing = true;
      browser.go(-1);
      return;
    }
    const wasPassing = passing;
    passing = false;

    if (from?.step && state?.idx === from.idx) {
      event.stopImmediatePropagation();
      if ((from.key ?? null) !== from.step.over) tellPage(withoutStep(from), fromUrl);
      moved();
      if (leaving) {
        left();
        return;
      }
      if (!answer) open[open.length - 1]?.close.current?.(); // the answer to an older ask closes nothing opened since
      setTimeout(check, CLOSES_WITHIN_MS);
      return;
    }
    if (wasPassing && state?.key === from?.key && state?.idx === from?.idx) {
      event.stopImmediatePropagation(); // back where they were: nothing moved
      check();
      return;
    }
    const kept = readKept(window.sessionStorage);
    const page = kept[state?.idx];
    if (page && page.over === (state.key ?? null)) {
      tellPage(page.state, page.url);
      delete kept[state.idx];
      writeKept(window.sessionStorage, kept);
    }
    moved();
    if (leaving) left();
    check();
  }
  // Before React Router's own listener and everybody else's.
  window.addEventListener('popstate', onPopState, true);

  // A call made while the step is on its way out waits for it: what it would write to is about to change.
  const whenSettled = (call) => (...args) => {
    if (leaving) leaving.waiting.push(() => call(...args));
    else call(...args);
  };

  const push = whenSettled((to, state) => {
    if (!onStep()) {
      inner.push(to, state);
      moved();
      return;
    }
    // In the step's place.
    const page = browser.state;
    if ((page.key ?? null) !== page.step.over) {
      const kept = readKept(window.sessionStorage);
      kept[page.idx] = { over: page.step.over, state: withoutStep(page), url: window.location.href };
      writeKept(window.sessionStorage, kept);
    }
    browser.replaceState({ ...withoutStep(page), idx: page.idx + 1 }, '');
    reportAs = 'PUSH';
    try {
      inner.replace(to, state);
    } finally {
      reportAs = null;
    }
    moved();
    check(); // a sheet that stays open over the new page
  });

  const replace = whenSettled((to, state) => {
    const step = browser.state?.step;
    inner.replace(to, state);
    if (step) browser.replaceState({ ...browser.state, step }, '');
    moved();
  });

  const go = whenSettled((delta) => {
    // Cancel tapped again because nothing had moved yet: the same Back, not one more.
    if (going && delta < 0) return;
    // The sheet it was asked from may close before the browser has moved: the step is on its way out already.
    clearTimeout(going);
    going = setTimeout(() => {
      going = null;
      check();
    }, LANDS_WITHIN_MS);
    if (delta < 0) asked = true;
    inner.go(onStep() && delta < 0 ? delta - 1 : delta);
  });

  let action = null; // how the last move is told, where it isn't how it was made
  return {
    get action() {
      return action ?? inner.action;
    },
    get location() {
      return inner.location;
    },
    createHref: inner.createHref,
    createURL: inner.createURL,
    encodeLocation: inner.encodeLocation,
    push,
    replace,
    go,
    listen(listener) {
      return inner.listen((update) => {
        action = reportAs;
        listener(action ? { ...update, action } : update);
      });
    },
    // `close` is a ref to what closes it. Returns what to call when it is gone.
    opened(close) {
      const entry = { close };
      open.push(entry);
      check();
      return () => {
        open.splice(open.indexOf(entry), 1);
        check();
      };
    },
    // Loaded again with a sheet open, or on the step of one: put right once the app has drawn.
    check,
    // For a test that loads the page again: nothing of this one may answer.
    dispose() {
      window.removeEventListener('popstate', onPopState, true);
      checking = true;
    },
  };
}

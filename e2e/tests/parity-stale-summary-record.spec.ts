import { Page, expect } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, endWorkout, pickExercise, prCelebration, setStepperPair, tapLogSet } from './support/exercises';
import { delayNetwork, failNetwork } from './support/faults';
import { waitForOutboxDrain } from './support/offline';
import { forEachConnectivityMode } from './support/parity';

// #326: no record may be celebrated against a best that is out of date.
//
// ExerciseDetail's summary is cached under "no live session" between workouts, so the copy it
// paints on the next visit was fetched BEFORE the last workout and is never refreshed when that
// workout ends. Until its refetch lands the record check read that copy: one round trip online, the
// whole retry run in lie-fi. Hard offline and pinned never had it -- the query is paused there, so
// the check already read history. The fix checks the summary's priors against history's
// (exerciseSummaryFromHistory.js#mergeBestWithHistory), which is refreshed after every set.
//
// ⚠️ The summary delay below is the CONDITION UNDER TEST, not a flake workaround. Locally a round
// trip is ~5ms and beats the tap, so without it online passes against the unfixed code; lower's
// ~800ms is what exposed it. Measured on the unfixed code (3 runs per mode): online and lie-fi fail
// every time in both specs, hard-offline and pinned pass. With the fix, all four pass.
const SUMMARY = /\/api\/people\/\d+\/exercises\/\d+\/summary/;
const LOWER_LIKE_LATENCY_MS = 800;

// One ordinary workout of one set, entirely on the server before returning -- so the ONLY stale
// thing in these specs is the cached summary, not a write still in the outbox.
async function workout(page: Page, reps: number) {
  const back = page.getByRole('button', { name: '← Log' });
  if (await back.isVisible()) await back.click();
  await pickExercise(page, 'Chin-up');
  await setStepperPair(page, 0, reps);
  await tapLogSet(page);
  await expect(page.getByText(/^Set \d+$/)).toHaveCount(1);
  await dismissPrCelebration(page);
  await waitForOutboxDrain(page);
  await endWorkout(page);
  await expect(page.getByRole('button', { name: 'End workout' })).toHaveCount(0);
  await waitForOutboxDrain(page);
}

async function reopenChinUp(page: Page) {
  const back = page.getByRole('button', { name: '← Log' });
  if (await back.isVisible()) await back.click();
  await pickExercise(page, 'Chin-up');
}

async function logReps(page: Page, reps: number) {
  await setStepperPair(page, 0, reps);
  await tapLogSet(page);
}

// The row first, THEN the overlay. The celebration is decided before the set is written, so once
// the row is on screen the overlay has had its chance -- checking "hidden" straight after the tap
// could pass before the overlay had rendered at all.
async function expectNoRecord(page: Page) {
  await expect(page.getByText(/^Set \d+$/)).toHaveCount(1);
  await expect(prCelebration(page)).toBeHidden();
}

forEachConnectivityMode<Record<string, never>>('no false "first time" record after an ordinary workout', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Stale');
    await workout(page, 10);
    await delayNetwork(page, SUMMARY, LOWER_LIKE_LATENCY_MS);
    return {};
  },
  navigate: reopenChinUp,
  act: (page) => logReps(page, 6),
  assert: expectNoRecord,
});

// "Last time" read the same out-of-date summary (#326, second half): after two workouts, reopening
// the exercise showed the workout BEFORE last until the summary's refetch landed -- a round trip
// online, the whole retry run in lie-fi. It now takes the more recent of the summary's and history's
// (mergeLastSessionWithHistory).
//
// ⚠️ SAMPLED PER ANIMATION FRAME, not asserted with a retrying matcher. The stale card corrects
// itself once the refetch lands, so `toBeVisible('BW×12')` would simply wait the bug out and pass
// against the unfixed code (e2e-tests.md: "a retrying matcher cannot assert 'this was never shown'").
// The sampler starts before the exercise is reopened and records whether the Last time card EVER
// held the previous workout's 10.
forEachConnectivityMode<Record<string, never>>('Last time shows the workout just finished, never the one before it', {
  critical: true,
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Stale');
    await workout(page, 10);
    await workout(page, 12);
    await delayNetwork(page, SUMMARY, LOWER_LIKE_LATENCY_MS);
    return {};
  },
  navigate: async (page) => {
    await page.evaluate(() => {
      const w = window as unknown as { __staleLastTime: boolean; __stopSampling: boolean };
      w.__staleLastTime = false;
      w.__stopSampling = false;
      // textContent, NOT innerText: the card label is `text-transform: uppercase`, and innerText
      // applies CSS -- it reads "LAST TIME", so a first cut matching "Last time" never recognised
      // the card and passed against the unfixed code.
      const tick = () => {
        for (const card of document.querySelectorAll<HTMLElement>('.summary-card')) {
          const text = card.textContent ?? '';
          if (text.startsWith('Last time') && text.includes('BW×10')) w.__staleLastTime = true;
        }
        if (!w.__stopSampling) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await reopenChinUp(page);
  },
  act: async () => {},
  assert: async (page) => {
    await expect(page.getByText('BW×12', { exact: true })).toBeVisible();
    const sawStale = await page.evaluate(() => {
      const w = window as unknown as { __staleLastTime: boolean; __stopSampling: boolean };
      w.__stopSampling = true;
      return w.__staleLastTime;
    });
    expect(sawStale, 'the Last time card showed the workout before last').toBe(false);
  },
});

// The realistic one, and not about "first time" at all. Opening Chin-up at the start of workout 2
// caches the no-live-session summary with a best of 10; nothing refreshes it after the 12. So on the
// third visit it still says 10, and 11 would have been celebrated as a record with 12 on the books.
forEachConnectivityMode<Record<string, never>>('no false record against a best one workout out of date', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Stale');
    await workout(page, 10);
    await workout(page, 12);
    await delayNetwork(page, SUMMARY, LOWER_LIKE_LATENCY_MS);
    return {};
  },
  navigate: reopenChinUp,
  act: (page) => logReps(page, 11),
  assert: expectNoRecord,
});

// The same card when the device is ONLINE for the workout but its History refreshes fail, and the
// signal then goes. The set is saved, so it is no longer in the outbox, and History never learned of
// it: "Last time" showed the workout before the one just finished until the connection came back.
// It now also reads the sets this page saved that its History does not hold yet
// (exerciseSummaryFromHistory.js#historyWithSavedSets). Measured on the unfixed code: every mode fails.
let release: () => void = () => {};
const HISTORY_SYNC = /\/api\/people\/\d+\/history\/sync/;

forEachConnectivityMode<Record<string, never>>('Last time shows a workout whose History refreshes all failed', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Stale');
    await workout(page, 10);
    // Still failing in the mode under test, so only the saved set itself can supply the 12. Let go
    // at the end of `assert`, so the parity harness can compare History with the server.
    const history = await failNetwork(page, HISTORY_SYNC);
    const summary = await failNetwork(page, SUMMARY);
    release = () => {
      history.stop();
      summary.stop();
    };
    await workout(page, 12);
    return {};
  },
  navigate: reopenChinUp,
  act: async () => {},
  assert: async (page) => {
    await expect(page.getByText('BW×12', { exact: true })).toBeVisible();
    await expect(page.getByText('BW×10', { exact: true })).toHaveCount(0);
    release();
  },
});

// The same card when the workout itself was done and ended in the mode under test. Offline, nothing of it
// is saved, so neither the summary nor History has it: the exercise named, prefilled and judged records
// against the workout before (nightly check, 2026-12-27). It is now also read from the queued sets of a
// workout already ended (useHistoryWithSavedSets.js). Measured on the unfixed code: lie-fi, hard-offline
// and pinned fail.
async function lastTimeIs12(page: Page) {
  await expect(page.getByText('BW×12', { exact: true })).toBeVisible();
  await expect(page.getByText('BW×10', { exact: true })).toHaveCount(0);
}

async function logAndEnd(page: Page, reps: number) {
  await reopenChinUp(page);
  await logReps(page, reps);
  await expect(page.getByText(/^Set \d+$/)).toHaveCount(1);
  await dismissPrCelebration(page);
  await endWorkout(page);
  await expect(page.getByRole('button', { name: 'End workout' })).toHaveCount(0);
}

forEachConnectivityMode<Record<string, never>>('Last time, the prefill and the records follow a workout just ended', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Stale');
    await workout(page, 10);
    return {};
  },
  navigate: (page) => logAndEnd(page, 12),
  act: reopenChinUp,
  assert: async (page) => {
    await lastTimeIs12(page);
    await expect(page.getByText(/^Set \d+$/)).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Reps' })).toHaveValue('12');
    await logReps(page, 11);
    await expectNoRecord(page);
  },
  // Saved now, and still one workout of one set, with today's 11 not part of it.
  afterReconnect: async (page) => {
    await lastTimeIs12(page);
    await expect(page.getByText(/^Set \d+$/)).toHaveCount(1);
  },
});

// The signal goes in the MIDDLE of the workout, so the server knows it, but not its last set nor its end.
forEachConnectivityMode<Record<string, never>>('Last time has every set of a workout that lost its signal halfway', {
  setup: async (page, request) => {
    await registerHousehold(page, request, 'Stale');
    await workout(page, 10);
    await reopenChinUp(page);
    await logReps(page, 11);
    await dismissPrCelebration(page);
    await waitForOutboxDrain(page);
    return {};
  },
  navigate: async (page) => {
    await reopenChinUp(page);
    await logReps(page, 12);
    await expect(page.getByText(/^Set \d+$/)).toHaveCount(2);
    await dismissPrCelebration(page);
    await endWorkout(page);
    await expect(page.getByRole('button', { name: 'End workout' })).toHaveCount(0);
  },
  act: reopenChinUp,
  assert: async (page) => {
    await expect(page.getByText(/^Set \d+$/)).toHaveCount(0);
    await expect(page.locator('.summary-card', { hasText: 'Last time' }).first()).toContainText('BW×11');
    await expect(page.locator('.summary-card', { hasText: 'Last time' }).first()).toContainText('BW×12');
  },
  afterReconnect: async (page) => {
    await expect(page.locator('.summary-card', { hasText: 'Last time' }).first()).toContainText('BW×12');
    await expect(page.getByText(/^Set \d+$/)).toHaveCount(0);
  },
});

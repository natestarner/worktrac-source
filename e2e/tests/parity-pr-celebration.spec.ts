import { expect } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { endWorkout, logSetAt, pickExercise, prCelebration, setStepperPair, tapLogSet } from './support/exercises';
import { waitForOutboxDrain } from './support/offline';
import { forEachConnectivityMode } from './support/parity';

// ⚠️ THIS IS THE SPEC THE WHOLE CLIENT-SIDE-DETECTION CHANGE EXISTS FOR.
//
// The PR celebration used to be raised from the log-set response's `isPR`, which meant it fired in
// exactly ONE of the four modes below:
//
//   online          the response arrives -> celebration                          PASSED
//   lie-fi          the mutation settles with data === undefined                 never fired
//   hard-offline    the mutation never settles at all                            never fired
//   pinned-offline  same                                                         never fired
//
// and after a reload mid-outage it never fired even once the write landed, because a replay from
// the durable outbox has no component observer to run `onSuccess`. A record set in a gym basement
// -- the app's actual use case -- was silently never celebrated, and no spec covered it.
//
// Detection now runs at DISPATCH from bests the client already holds (utils/prDetection.js), so
// there is one code path and no connectivity branch. This spec is what keeps that true.
//
// TO VERIFY IT IS NOT VACUOUS: move the showCelebration call in ExerciseDetail#handleLogSet back
// into logSetMutation.onSuccess. The three degraded modes must fail. A parity spec that passes
// either way guards nothing (resilience.md).
//
// Note `assert` never branches on ctx.mode -- that is the rule, and it is also the claim: the
// person sees the same thing whatever the network is doing.
forEachConnectivityMode<{ personName: string }>('a PR is celebrated the moment it is logged', {
  critical: true,
  setup: async (page, request) => {
    const personName = 'Celeb';
    await registerHousehold(page, request, personName);
    // Establish a beatable baseline ONLINE, so the set logged inside the mode is a genuine record
    // rather than a first-ever set (which is deliberately presented as a baseline, not a PR).
    await pickExercise(page, 'Barbell Bench Press');
    await setStepperPair(page, 135, 5);
    await tapLogSet(page);
    const first = prCelebration(page);
    await expect(first).toBeVisible();
    await first.click({ force: true });
    await expect(first).toBeHidden();
    // Back to the picker, then straight back in. Logging a set leaves the exercise screen open and
    // `navigate` below searches the picker, so the trip out is needed either way -- but the trip
    // BACK IN is what makes this deterministic: it refetches exerciseSummary and history ONLINE
    // with the baseline in them.
    //
    // Without it the mode is entered with caches that may predate the baseline set (the write's
    // invalidation races the mode switch), the prior best reads as absent, and the set logged
    // in-mode is treated as a first-ever one. That is the app degrading honestly; it just is not
    // what this spec means to measure. The control is "<- Log", not "Back" -- the App
    // Settings screen is the one with a "Back".
    await page.getByRole('button', { name: '← Log' }).click();
    await pickExercise(page, 'Barbell Bench Press');
    // The Best card, which is what proves exerciseSummary actually landed with the baseline in it.
    // Not the "Last time" card: this workout is still live, so getLastSession excludes it and
    // there is no previous session to show. 135 x (1 + 5/30) = 157.5.
    await expect(page.locator('.best-set', { hasText: '135 lb × 5' })).toBeVisible();
    await page.getByRole('button', { name: '← Log' }).click();
    return { personName };
  },

  navigate: async (page) => {
    await pickExercise(page, 'Barbell Bench Press');
  },

  act: async (page) => {
    // Heavier AND more reps, so this takes both set-level records at once.
    await setStepperPair(page, 185, 8);
    await tapLogSet(page);
  },

  assert: async (page) => {
    const celebration = page.getByText('New PR!');
    await expect(celebration).toBeVisible();

    // Both records, in ONE overlay -- not a queue of them. Three queued overlays at the old 2800ms
    // each would have blocked the screen for eight seconds between sets.
    //
    // Asserted by the badge LABELS, not just the numbers: two bare figures stacked with only an
    // icon between them do not say which record is which, and naming them is the whole point of
    // differentiating the types.
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Top weight');
    await expect(dialog).toContainText('Est. 1RM');
    await expect(dialog).toContainText('185 lb'); // the top weight
    await expect(dialog).toContainText('234.3 lb'); // 185 x (1 + 8/30), under the 12-rep cap

    // It PERSISTS. The old 2800ms auto-dismiss meant a record set mid-conversation was missed, so
    // the overlay now waits for a person. Three seconds is comfortably past the old timer.
    await page.waitForTimeout(3200);
    await expect(celebration).toBeVisible();

    // And every exit works. The button first, since it is the one a thumb finds.
    await page.getByRole('button', { name: 'Nice' }).click();
    await expect(celebration).toBeHidden();
  },

  afterReconnect: async (page) => {
    // The set really did land, and the board agrees with what was celebrated. This is the half
    // `assert` cannot see while degraded: a celebration that fired over a write that never synced
    // would be a lie, and this is what rules that out.
    await page.getByRole('link', { name: 'PRs' }).click();
    await expect(page.getByTestId('pr-row').filter({ hasText: 'Barbell Bench Press' })).toBeVisible();
  },
});

// The session-volume record is the one celebrated measure that is not a property of the set just
// logged, so it gets its own coverage: it must fire ONCE, on the set that carries the running total
// past the old record, and stay quiet for the rest of the workout.
//
// ⚠️ This is the behaviour that could not have been built with a "have I celebrated this session?"
// flag: the only natural key for one is the session id, and contextSessionId is null for a person's
// entire offline stretch -- so the guard would be dead in three of the four modes this runs in.
// The crossing test is stateless, which is why it survives them.
forEachConnectivityMode<{ personName: string }>('a session-volume record fires once, not once per set', {
  setup: async (page, request) => {
    const personName = 'Vol';
    await registerHousehold(page, request, personName);
    // A one-set baseline workout: 100 x 10 = 1000 lb of volume to beat.
    await pickExercise(page, 'Barbell Bench Press');
    await setStepperPair(page, 100, 10);
    await tapLogSet(page);
    const first = prCelebration(page);
    await expect(first).toBeVisible();
    await first.click({ force: true });
    await expect(first).toBeHidden();
    // End it, so the next workout is a new session and its volume starts from zero. The confirm
    // is scoped to the dialog -- the SessionBar's own button carries the same name.
    await endWorkout(page);
    await expect(page.getByRole('button', { name: 'End workout' })).toHaveCount(0);
    // The baseline set and the End on the server before re-entering. Without this, against lower's
    // ~800ms writes, the re-entry fetched a summary from before the set landed, nothing refetched
    // it, and the "Last time" guard below timed out. See the bodyweight spec below.
    await waitForOutboxDrain(page);
    // Back to the picker and in again, so exerciseSummary and history are refetched ONLINE with
    // the baseline workout in them -- see the note in the spec above for why that matters.
    const back = page.getByRole('button', { name: '← Log' });
    if (await back.isVisible()) await back.click();
    await pickExercise(page, 'Barbell Bench Press');
    await expect(page.getByText('100lb×10', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '← Log' }).click();
    return { personName };
  },

  navigate: async (page) => {
    await pickExercise(page, 'Barbell Bench Press');
  },

  act: async (page) => {
    // Three light sets of 60 lb x 10 = 600 each. Running total 600, 1200, 1800 against a record of
    // 1000, so the SECOND set is the crossing and the third must stay quiet.
    //
    // 60 x 10 also keeps every set below the est. 1RM and top-weight records set at 100 x 10, so
    // the only thing that can fire here is volume -- otherwise this would pass on the wrong record.
    let fired = 0;
    for (let i = 0; i < 3; i++) {
      await setStepperPair(page, 60, 10);
      await tapLogSet(page);
      const celebration = page.getByText('New PR!');
      if (await celebration.isVisible()) {
        // Whatever fires here must be the VOLUME record. Every set is 60x10, below the 100x10
        // baseline on both weight and estimate, so a "Top weight" or "Est. 1RM" badge would mean
        // the prior bests were not actually loaded and this spec is measuring nothing.
        await expect(page.getByRole('dialog')).toContainText('Volume');
        fired += 1;
        await celebration.click({ force: true });
        await expect(celebration).toBeHidden();
      }
      await expect(page.getByText(/^Set \d+$/)).toHaveCount(i + 1);
    }
    // EXACTLY ONCE. Zero would mean the crossing never fired; two or three would mean the record
    // is chasing itself, which is what including the current session in the prior best causes.
    expect(fired).toBe(1);
  },

  assert: async (page) => {
    // All three sets landed, and no celebration is left on screen -- if the third set had re-fired
    // (the record chasing itself, which is what including the current session in the prior best
    // would cause) the overlay would still be up here.
    await expect(page.getByText(/^Set \d+$/)).toHaveCount(3);
    await expect(prCelebration(page)).toBeHidden();
  },
});

// Volume is measured in each exercise's own unit (utils/sessionVolume.js): total reps for an
// unloaded exercise, which weight x reps used to flatten to a permanent 0 lb so the record could
// never fire. And an exercise's FIRST workout is the volume baseline, never a volume record --
// while its first set still gets a card, which is what makes the overlay appear in setup at all.
forEachConnectivityMode<{ personName: string }>('a bodyweight volume record counts reps, and a first workout claims none', {
  setup: async (page, request) => {
    const personName = 'BwVol';
    await registerHousehold(page, request, personName);
    // Baseline: one workout of 10 chin-ups. The first-ever set gets a card (the quiet first-time
    // one, or "New PR!" if its summary had not landed yet), and it must NOT list a volume record.
    await pickExercise(page, 'Chin-up');
    await setStepperPair(page, 0, 10);
    await tapLogSet(page);
    const first = prCelebration(page);
    await expect(first).toBeVisible();
    await expect(page.getByRole('dialog')).not.toContainText('Volume');
    await first.click({ force: true });
    await expect(first).toBeHidden();
    await endWorkout(page);
    await expect(page.getByRole('button', { name: 'End workout' })).toHaveCount(0);
    // The baseline set AND the End on the server before anything below reads them back. THIS is
    // the load-bearing line. The End queues behind the set in the serial outbox, and against
    // lower's ~800ms writes neither had landed by the time this setup used to return -- so the mode
    // began over caches that did not hold the baseline yet: a first set celebrated as a first-ever
    // one, a volume crossing that never fired, or the ended workout's set listed as "Set 1".
    // Measured locally with every API call delayed 750ms: 0/32 passed without this, 32/32 with it.
    await waitForOutboxDrain(page);
    // Out and back in, so exerciseSummary/history are refetched ONLINE holding the baseline.
    // Ending a workout may already have returned to the picker.
    const back = page.getByRole('button', { name: '← Log' });
    if (await back.isVisible()) await back.click();
    await pickExercise(page, 'Chin-up');
    // ⚠️ The "Last time" card, NOT the Best card's "10 reps". The Best card folds in sets that are
    // still saving (effectiveBest over pendingBeforeSession -- which includes a create from a
    // workout already ended), so it passed on the in-flight baseline write itself and proved
    // nothing about the server. "Last time" is only ever filled by a summary the server returned,
    // so if the drain above ever stops doing its job this fails HERE, in setup, instead of letting
    // the mode run over the wrong data.
    await expect(page.getByText('BW×10', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '← Log' }).click();
    return { personName };
  },

  navigate: async (page) => {
    await pickExercise(page, 'Chin-up');
  },

  act: async (page) => {
    // Two sets of 6: neither beats the 10-rep best set, so the only record available is volume --
    // 6 total (short of 10), then 12 (past it). The SECOND set is the crossing.
    await setStepperPair(page, 0, 6);
    await tapLogSet(page);
    await expect(page.getByText(/^Set \d+$/)).toHaveCount(1);
    await expect(prCelebration(page)).toBeHidden();

    await setStepperPair(page, 0, 6);
    await tapLogSet(page);
    const celebration = page.getByText('New PR!');
    await expect(celebration).toBeVisible();
  },

  assert: async (page) => {
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Volume');
    await expect(dialog).toContainText('12 reps');
    await page.getByText('New PR!').click({ force: true });
    await expect(page.getByText('New PR!')).toBeHidden();
  },
});

// The rest of the card: what the record beat, and "Your climb", the bests that led to it. Both are read
// from what the device already holds (utils/prCard.js), so they are there in a basement gym too -- which is
// the claim here. Red if the climb is ever read from the server instead of History.
forEachConnectivityMode<{ personName: string }>('a PR says what it beat, and draws the climb to it', {
  setup: async (page, request) => {
    const personName = 'Climb';
    await registerHousehold(page, request, personName);
    // Two workouts that each raise the best, so today's record is the third point of the line.
    for (const weight of [100, 110]) {
      await pickExercise(page, 'Barbell Bench Press');
      await logSetAt(page, weight, 5);
      await endWorkout(page);
      await expect(page.getByRole('button', { name: 'End workout' })).toHaveCount(0);
      await waitForOutboxDrain(page);
      const back = page.getByRole('button', { name: '← Log' });
      if (await back.isVisible()) await back.click();
    }
    await pickExercise(page, 'Barbell Bench Press');
    // From the server's own answer: see the bodyweight spec above.
    await expect(page.getByText('110lb×5', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '← Log' }).click();
    return { personName };
  },

  navigate: async (page) => {
    await pickExercise(page, 'Barbell Bench Press');
  },

  act: async (page) => {
    await setStepperPair(page, 120, 5);
    await tapLogSet(page);
  },

  assert: async (page) => {
    const card = prCelebration(page);
    await expect(card).toBeVisible();
    // 110 x 5 is 128.3 and 120 x 5 is 140: 11.7 more, and 10 lb more on the bar.
    await expect(card).toContainText('Beat your best by 11.7 lb');
    await expect(card).toContainText('+10 lb');

    await card.getByRole('button', { name: 'See your climb' }).click();
    const back = card.getByRole('button', { name: 'Back to the record' });
    await expect(back).toBeVisible();
    // 100 x 5 is 116.7, so 23.3 over the climb: two records, since the first set of all beat nothing.
    await expect(card).toContainText('+23.3 lb');
    await expect(card).toContainText('over 2 PRs');
    // Reading the graph is not leaving: a tap on it keeps the card.
    await card.getByText('+23.3 lb').click();
    await expect(back).toBeVisible();
    await back.click();
    await expect(card.getByRole('button', { name: 'See your climb' })).toBeVisible();
    // And the record's page still closes on a tap.
    await page.getByText('New PR!').click();
    await expect(prCelebration(page)).toBeHidden();
  },
});

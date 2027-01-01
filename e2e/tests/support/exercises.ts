import { Locator, Page, expect } from '@playwright/test';
import { waitForOutboxDrain } from './offline';

// After the favorites redesign, a newly-registered person's Log picker is empty (it only shows
// their favorites and previously-logged exercises). Selecting an exercise for the first time
// means searching the catalog, then tapping the result chip. Works whether or not the exercise
// is already in the person's list.
export async function pickExercise(page: Page, name: string) {
  await searchFor(page, name);
  await page.getByRole('button', { name, exact: true }).click();
}

// The Log tab's exercise search is its own SCREEN (ExerciseSearchScreen): on the Log page the
// search "field" is a BUTTON named "Search all exercises" (always showing that placeholder), and
// tapping it opens the screen with the real field focused. So "is the picker
// showing?" is searchTrigger, and typing a search is searchFor -- never a bare
// getByPlaceholder('Search all exercises').fill(), which finds nothing until the screen is open.
// docs/architecture/exercise-search-history.md has why.
export function searchTrigger(page: Page) {
  return page.getByRole('button', { name: 'Search all exercises', exact: true });
}

// The open search screen (a region), and its field.
export function searchScreen(page: Page) {
  return page.getByRole('region', { name: 'Exercise search' });
}
export function searchField(page: Page) {
  return searchScreen(page).getByPlaceholder('Search all exercises');
}

// Open the search screen if it isn't already, and type `term` into its field.
export async function searchFor(page: Page, term: string) {
  if ((await searchScreen(page).count()) === 0) await searchTrigger(page).click();
  await searchField(page).fill(term);
}

// Close the search screen with its Cancel, which brings the Log page back and drops whatever was
// typed: the next search starts empty. A no-op when it isn't open.
export async function closeSearch(page: Page) {
  const screen = searchScreen(page);
  if ((await screen.count()) === 0) return;
  await screen.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(screen).toHaveCount(0);
}

// The routine builder page (2026-12-04): building or editing a routine is its own page, a region
// named "Routine builder". Scope builder assertions to it -- its add screen reuses the Log search's
// placeholder ("Search all exercises"), and the Routines list sits behind the same tab.
// The Routines tab opens on Explore for someone with nothing of their own (Duet loop 5, N7), and on Programs while one
// is under way: pick the view wanted, even when it already looks picked. Until their list has loaded where it opened
// is only a guess, and choosing holds it there.
async function showView(page: Page, view: 'Routines' | 'Programs', newButton: string) {
  const picked = page.getByRole('group', { name: 'Show', exact: true }).getByRole('button', { name: view, exact: true });
  await expect(async () => {
    // The switch is always there with programs, and its button can show before it on that guess alone.
    if (view === 'Programs' || (await picked.isVisible())) await picked.click({ timeout: 1000 });
    await expect(page.getByRole('button', { name: newButton, exact: true })).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20000 });
}

export async function showMyRoutines(page: Page) {
  await showView(page, 'Routines', 'New routine');
}

export async function showMyPrograms(page: Page) {
  await showView(page, 'Programs', 'New program');
}

// Opens the routine builder for a new routine from the Routines tab. The tap is part of the retry: on a
// slow server the person's empty list can arrive between seeing the button and pressing it, and the tab
// then lands on Explore, taking the button with it (lower, 2026-12-23).
export async function startNewRoutine(page: Page) {
  await expect(async () => {
    await showMyRoutines(page);
    await page.getByRole('button', { name: 'New routine' }).click({ timeout: 5000 });
    await expect(routineBuilder(page)).toBeVisible({ timeout: 5000 });
  }).toPass({ timeout: 30000 });
}

export function routineBuilder(page: Page) {
  return page.getByRole('region', { name: 'Routine builder' });
}

// The builder's Tags sheet: under More options until the person has picked something, then a row on the page.
export async function openRoutineTags(page: Page) {
  const row = routineBuilder(page).getByRole('button', { name: /^Tags / });
  if (!(await row.isVisible())) await routineBuilder(page).getByRole('button', { name: 'More options' }).click();
  await row.or(page.getByRole('dialog', { name: 'More options' }).getByRole('button', { name: /^Tags/ })).click();
  return page.getByRole('dialog', { name: 'Tags' });
}

// The builder's add screen: a region named "Add exercises".
export function routinePicker(page: Page) {
  return page.getByRole('region', { name: 'Add exercises' });
}

// Adds exercises to the routine on the builder page, in this order, in ONE trip to the add screen:
// search each name, tick it, then "Add N". Starts and ends on the builder.
// `section` picks Warm-up or Cool-down first (offered with the timed routines' early access).
export async function addExercisesToRoutine(page: Page, names: string[], section?: 'Warm-up' | 'Cool-down') {
  // Every box of a routine with sections has its own, "Add exercises to Warm-up".
  await routineBuilder(page).getByRole('button', { name: /^Add exercises/ }).first().click();
  const picker = routinePicker(page);
  await expect(picker).toBeVisible();
  const sections = picker.getByRole('group', { name: 'Add to section' });
  if (section || (await sections.isVisible())) await sections.getByRole('button', { name: section ?? 'Workout' }).click();
  const field = picker.getByPlaceholder('Search all exercises');
  for (const name of names) {
    await field.fill(name);
    const result = picker.getByRole('button', { name, exact: true });
    await result.click();
    await expect(result).toHaveAttribute('aria-pressed', 'true');
  }
  const where = section ? `the ${section.toLowerCase()}` : 'the routine';
  await picker.getByRole('button', { name: `Add ${names.length} to ${where}` }).click();
  await expect(routineBuilder(page)).toBeVisible();
}

// An empty circuit at the end of the Workout, from More options, for either kind of routine.
export async function addEmptyCircuit(page: Page) {
  await routineBuilder(page).getByRole('button', { name: 'More options' }).click();
  await page.getByRole('dialog', { name: 'More options' }).getByRole('button', { name: /^Superset\/circuit/ }).click();
  await expect(page.locator('[data-empty-circuit]')).toBeVisible();
}

// Exercises of a timed routine into the empty circuit: the first by a real drag, the others from their own sheet.
export async function dragIntoCircuit(page: Page, first: string, ...others: string[]) {
  const builder = routineBuilder(page);
  const place = page.locator('.circuit-empty');
  const center = async (of: Locator) => {
    const at = (await of.boundingBox())!;
    return [at.x + at.width / 2, at.y + at.height / 2] as const;
  };
  // The grip just below the sticky top bar, which leaves the circuit under it on screen too.
  const grip = builder.getByRole('button', { name: `Reorder: ${first} (` });
  await grip.evaluate((el) => {
    el.style.scrollMarginTop = '100px';
    el.scrollIntoView({ block: 'start', behavior: 'instant' });
  });
  await expect(place).toBeInViewport({ ratio: 0.5 });
  await page.mouse.move(...(await center(grip)));
  await page.mouse.down();
  await page.mouse.move(...(await center(place)), { steps: 12 });
  await expect(place).toHaveClass(/drop-between--over/);
  await page.mouse.up();
  await expect(place).toHaveCount(0);
  // dnd-kit drops any click in the first 50 ms after a drop, so that letting go isn't a tap too. No finger is that
  // quick; a test on lower was, on nine first tries (2026-12-29).
  await page.waitForTimeout(100);
  for (const name of others) {
    await builder.getByRole('button', { name: `Details: ${name} (` }).click();
    await page.getByRole('button', { name: `Add to a superset or circuit: ${name}` }).click();
    await page.getByRole('dialog', { name: `Where ${name} goes` }).getByRole('button', { name: /^Superset\/circuit/ }).click();
    const sheet = page.getByRole('dialog', { name, exact: true });
    if (await sheet.isVisible()) await sheet.getByRole('button', { name: 'Done', exact: true }).click();
  }
}

// One exercise, one trip: the shape every spec used with the old dialog.
export async function addExerciseToRoutine(page: Page, name: string) {
  await addExercisesToRoutine(page, [name]);
}

// The exercise screen's one big button, whatever it reads: "Log set" (or "Log set for Sam", or "Add set to Mon, Dec 28" in a past workout), or
// "Enter a weight" on the first set of an exercise that expects one. For "is the exercise screen
// open?" checks; tap it with tapLogSet.
export function logSetButton(page: Page) {
  return page.getByRole('button', { name: /^(Log set|Add set to|Enter (a weight|reps|a time))/ });
}

// Taps Log set for whatever is on screen, the way every spec did before load types (2026-11-24).
//
// A person's FIRST set of an exercise that expects a weight (load_type 'external', e.g. Barbell
// Back Squat) now asks for one: Log set is disabled and reads "Enter a weight". A blank used to log
// 0, a bodyweight set, so a spec that tapped Log set there meant exactly that -- and typing 0, as
// the hint under the button says ("Enter 0 for bodyweight"), still logs it. Anywhere else this is
// just the tap.
//
// ⚠️ It waits for the screen to be ready first, because that is when the screen KNOWS whether
// there is history: before then nothing is asked (ExerciseDetail's `prefill != null`), so an
// earlier check would see an enabled button that then flips. `data-ready` is the
// condition the "Last time" card draws on, and unlike the card it is there on every phone: the smallest
// draw none for a brand-new exercise.
export async function tapLogSet(page: Page) {
  await expect(page.locator('.log-entry-card[data-ready="true"]')).toBeVisible();
  const asking = page.getByRole('button', { name: 'Enter a weight' });
  const weight = page.getByRole('textbox', { name: /^Weight \(/ });
  const logSet = page.getByRole('button', { name: /^(Log set|Add set to)/ });
  // Polled, not checked once: on a just-created exercise under lie-fi the cards can draw a beat
  // before the device's History answers, and only then does the screen know to ask.
  await expect
    .poll(async () => {
      if (await asking.isVisible()) {
        await weight.fill('0');
        await weight.press('Enter');
      }
      return (await logSet.count()) > 0 && (await logSet.first().isEnabled());
    })
    .toBe(true);
  await logSet.first().click();
}

// Back to the Log picker from an exercise's detail screen. NOT the "Log" tab link: routing to
// /app/log is a no-op when you are already there, and the picker only renders while
// `selectedExerciseId` is null -- so the tab link leaves you on the exercise you were already on.
export async function backToPicker(page: Page) {
  await page.getByRole('button', { name: /^← (Log|Workout)$/ }).click();
  await expect(searchTrigger(page)).toBeVisible();
}

// Create a custom exercise via the always-present "+ Add your own exercise" button (on the Log
// picker or the routine modal). Creating it auto-favorites it and opens its detail screen.
export async function addOwnExercise(page: Page, name: string) {
  await page.getByRole('button', { name: '+ Add your own exercise' }).click();
  await page.getByPlaceholder('Exercise name').fill(name);
  // The modal has a setup-field "Add" chip button and the submit "Add" button; submit is last.
  await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).last().click();
}

// 'Time' is the second stepper for a duration-tracked exercise (a plank), where it replaces
// 'Reps'. It does not collide with the .stepper-row text filter below: no row's label contains
// another's.
export type StepperLabel = 'Weight' | 'Reps' | 'Time';

// Weight/reps are steppers with a real <input> for the value (it selects its text on focus, so
// typing replaces the prefill instead of appending to it -- see WeightRepsStepper.jsx). `fill`
// overwrites the whole value directly regardless of that, so it's just fill + commit; the input
// commits on blur/Enter, not on every keystroke, hence the trailing `press('Enter')`. Wrapped in
// expect.poll because ExerciseDetail's computePrefillDraft effect re-seeds the draft when the
// summary / session-sets queries settle, which can land after this and stomp the value -- the
// same race offline-reads.spec.ts's setWeight documents.
// The weight row is "Weight (lb)" on a Weight & reps exercise, "Added (lb)" on a bodyweight one and "Help (lb)"
// on an assisted machine (utils/exerciseLoad.js#weightLabel); all three are the Weight stepper.
function stepperRow(page: Page, label: StepperLabel) {
  // Found by the field's own name: the Log screen's rows carry no visible label since Duet loop 5
  // (N32), only a caption under each number.
  const input = label === 'Weight' ? 'input[aria-label^="Weight"], input[aria-label^="Added"], input[aria-label^="Help ("]' : `input[aria-label="${label}"]`;
  return page.locator(`.stepper-row:has(${input})`);
}

// A bodyweight move hides its weight box behind "+ Add weight" until it is asked for, or until
// there is added weight to show (Duet loop 5, N32). Tapping it is what a person does to add a vest,
// so every helper that types a weight goes through here. Does nothing where the box is showing.
export function addWeightButton(page: Page) {
  return page.getByRole('button', { name: '+ Add weight', exact: true });
}

export async function revealWeight(page: Page) {
  const add = addWeightButton(page);
  if (await add.isVisible()) {
    await add.click();
    await expect(add).toHaveCount(0);
  }
}

// The weight box of a bodyweight move ("Added (lb)"), opened first if it is hidden.
export async function addedWeightField(page: Page, unit = 'lb') {
  await revealWeight(page);
  return page.getByRole('textbox', { name: `Added (${unit})`, exact: true });
}

// A blank box is not a 0: its number hasn't been filled in yet.
async function shownNumber(value: Locator) {
  const text = await value.inputValue();
  return text === '' ? NaN : Number(text);
}

export async function setStepper(page: Page, label: StepperLabel, target: number) {
  if (label === 'Weight') await revealWeight(page);
  const value = stepperRow(page, label).locator('.stepper-value');

  await expect
    .poll(
      async () => {
        if ((await shownNumber(value)) === target) return target;
        await value.fill(String(target));
        await value.press('Enter');
        return await shownNumber(value);
      },
      { timeout: 20000 },
    )
    .toBe(target);
}

function stepperValue(page: Page, label: StepperLabel) {
  return stepperRow(page, label).locator('.stepper-value');
}

// Sets BOTH steppers, then re-checks them together.
//
// setStepper on its own is not enough. It polls until the value it typed reads back, but
// computePrefillDraft re-seeds the draft whenever the summary / session-sets queries settle, and
// that can land *after* the poll succeeded and *before* the "Log set" click. Locally those queries
// return in milliseconds so the race is almost never lost; against a deployed backend it is, and
// the set is silently logged at the 45 lb prefill default instead of the target.
//
// Re-verifying the pair after both are set is what closes the window that matters: a re-seed
// stomps BOTH fields, so checking reps also catches a stomped weight.
export async function setStepperPair(page: Page, weight: number, reps: number) {
  await expect
    .poll(
      async () => {
        await revealWeight(page);
        if ((await shownNumber(stepperValue(page, 'Weight'))) !== weight) {
          await setStepper(page, 'Weight', weight);
        }
        if ((await shownNumber(stepperValue(page, 'Reps'))) !== reps) {
          await setStepper(page, 'Reps', reps);
        }
        const w = await shownNumber(stepperValue(page, 'Weight'));
        const r = await shownNumber(stepperValue(page, 'Reps'));
        return `${w}x${r}`;
      },
      { timeout: 30000 },
    )
    .toBe(`${weight}x${reps}`);
}

// The celebration card, whichever headline it carries: "New PR!" for a record, or "Your first set in Huddle!"
// for a person's very first set, once the server has confirmed it (first-time-celebration.spec.ts).
//
// ⚠️ An exercise's first workout is quiet (Nate, 2026-12-27): no card for its first set, or for one that beats it,
// once its summary has landed. A spec that taps straight after pickExercise can beat the summary and get "New PR!",
// and both are correct. So use this only for "dismiss it if it is up" there; for a real "New PR!", log the set to
// beat in an earlier workout (intoNextWorkout below).
export function prCelebration(page: Page) {
  return page.locator('[role="dialog"][aria-labelledby="pr-celebration-title"]');
}

// Dismisses the PR celebration if one is on screen, and does nothing if not.
//
// NEEDED AFTER EVERY BARE "Log set" CLICK. The overlay is a full-viewport fixed scrim, so while
// it is up every subsequent click is intercepted. It used to clear itself after 2800ms, which
// meant Playwright's actionability auto-wait simply waited it out and no spec had to think about
// it; it now persists until dismissed (a record set mid-conversation should not be missed), so a
// spec that logs a PR and then clicks anything else will hang until timeout instead.
//
// The isVisible() check is NOT a race, and that is a property of the redesign rather than luck:
// PR detection is client-side and runs at dispatch, so if a record fell the overlay is already
// rendered by the time click() resolves. Back when it waited on the log-set response, this exact
// helper would have been flaky.
//
// Either card: "New PR!" or "Your first set in Huddle!" (prCelebration above).
export async function dismissPrCelebration(page: Page) {
  if (await prCelebration(page).isVisible()) await tapCelebrationAway(page);
}

// It takes no tap in its first half second, so a double tap on Log set doesn't close it unseen: tap again until
// it has gone, as a person would. `nice`: by its button.
export async function tapCelebrationAway(page: Page, { nice = false }: { nice?: boolean } = {}) {
  const celebration = prCelebration(page);
  const target = nice ? celebration.getByRole('button', { name: 'Nice' }) : celebration;
  await expect(celebration).toBeVisible();
  await expect(async () => {
    if (await celebration.isVisible()) await target.click({ force: !nice });
    await expect(celebration).toBeHidden({ timeout: 400 });
  }).toPass();
}

// Ends the active person's workout through the bar and its "End this workout?" sheet, then closes
// the sheet if it stays open with "Beat these next time" or "Who else trains with you?".
//
// USE THIS RATHER THAN CLICKING "End workout" TWICE. The sheet is a Modal, so until it closes every
// click on the page behind it is intercepted -- the same trap as the PR celebration above. After
// the End it either closes, or (something to beat next time, or a one-person household not asked yet) stays open
// retitled "Workout done". The End tap renders either outcome in the same commit, so once the
// "End this workout?" title is gone, whether the "Workout done" one is there is already settled.
export async function endWorkout(page: Page) {
  await page.getByRole('button', { name: 'End workout' }).first().click();
  // Named for somebody who isn't whoever is signed in: "End Sam’s workout?"
  const asking = page.getByRole('dialog', { name: /^End (this|.+’s) workout\?$/ });
  await asking.getByRole('button', { name: 'End workout' }).click();
  await expect(asking).toBeHidden();
  const done = page.getByRole('dialog', { name: 'Workout done' });
  if (await done.isVisible()) {
    // The X, which closes it without answering the question.
    await done.getByRole('button', { name: 'Close' }).click();
    await expect(done).toBeHidden();
  }
}

// Done on "Workout done". Like a record's card it takes no tap in its first half second (useSettled).
export async function tapDone(card: Locator) {
  await expect(card).toBeVisible();
  await expect(async () => {
    if (await card.isVisible()) await card.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(card).toBeHidden({ timeout: 400 });
  }).toPass();
}

// The bar at the bottom while a workout runs WITHOUT a routine: the exercise logged last and "2 sets · since
// 8:54 AM", or "Workout in progress" before the first set. A routine's bar has the same region name and does
// not match, so "the workout's bar is gone" stays true while a routine runs.
export function workoutBar(page: Page) {
  return page.getByRole('region', { name: 'Workout in progress' }).filter({ hasText: /\bsince\b|Workout in progress/ });
}

// Ends the workout and opens the exercise again in the next one, where a set that beats the last is a real
// "New PR!". `lastTime` is that workout as the "Last time" card writes it ("135lb×5"): only a summary the server
// has answered fills it, so what follows is judged against the workout just ended.
export async function intoNextWorkout(page: Page, exercise: string, lastTime: string) {
  await endWorkout(page);
  await expect(page.getByRole('button', { name: 'End workout' })).toHaveCount(0);
  await waitForOutboxDrain(page);
  const back = page.getByRole('button', { name: '← Log' });
  if (await back.isVisible()) await back.click();
  await pickExercise(page, exercise);
  await expect(page.locator('.summary-card:not(.summary-card--record)').getByText(lastTime, { exact: true })).toBeVisible();
}

// Logs one set at an exact weight/reps, and dismisses its card if it gets one (in an exercise's first workout it
// usually doesn't).
//
// Use this rather than driving setStepper yourself -- see setStepperPair above for why, and note
// the failure mode is remote from the cause: a 315x2 logged as 45x2 is no longer a PR, so what you
// actually see is a missing celebration or a records/sort assertion reading a number nobody typed.
export async function logSetAt(page: Page, weight: number, reps: number) {
  const setRows = page.getByText(/^Set \d+$/);
  const rowsBefore = await setRows.count();

  await setStepperPair(page, weight, reps);
  await page.getByRole('button', { name: /^(Log set|Add set to)/ }).click();

  // Wait for this set's own row before returning, so the prefill re-seed that THIS write triggers
  // has already fired by the time the next call starts typing -- otherwise the race just moves to
  // the following set. A card is decided before the set is written, so it is up by now if there is one.
  await expect(setRows).toHaveCount(rowsBefore + 1);
  await dismissPrCelebration(page);
}


// The Time stepper shows m:ss in both states. Tapping it opens the min/sec wheel
// (DurationWheel) rather than a keyboard, because a phone's numeric keypad has no colon key --
// which is the whole reason the picker exists. The field itself stays a real <input>, read-only,
// so `inputValue()` still reads the committed value back; only `fill()` no longer applies.
function asClock(totalSeconds: number) {
  const m = Math.floor(totalSeconds / 60);
  const sec = totalSeconds % 60;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

// Drives the wheel by DIGIT TYPEAHEAD, not by scrolling and not by N arrow presses. Scroll-driving
// a scroll-snap container from Playwright means racing momentum and snap physics for a value we
// then have to read back -- inherently flaky, and slow. Typing "4" "5" into the seconds column is
// one deterministic step, and it exercises the same keyboard interface that answers the
// "unrequested overlay over a mouse-and-keyboard session" objection in the app itself.
export async function setHoldSeconds(page: Page, target: number) {
  const value = page.locator('.stepper-row:has(input[aria-label="Time"])').locator('.stepper-value');
  const expected = asClock(target);

  await expect
    .poll(
      async () => {
        if ((await value.inputValue()) === expected) return expected;

        await value.click();
        const sheet = page.getByRole('dialog');
        await expect(sheet).toBeVisible();

        // Both columns every time, including a zero: the wheel keeps whatever the field already
        // held, so leaving a column untouched leaves the PREVIOUS set's minutes in place.
        for (const [name, digits] of [
          ['Minutes', String(Math.floor(target / 60))],
          ['Seconds', String(target % 60)],
        ] as const) {
          const column = sheet.getByRole('listbox', { name });
          // focus(), not click(): the column's centre is an option row, and clicking it would
          // select whatever happens to be sitting in the selection band. Focusing also blurs the
          // other column, which resets its typeahead buffer -- so these digits mean the same
          // thing on a retry as they did on the first attempt.
          await column.focus();
          for (const digit of digits) await column.press(digit);
        }

        await sheet.getByRole('button', { name: 'Done' }).click();
        await expect(sheet).toBeHidden();
        return value.inputValue();
      },
      { timeout: 20000 },
    )
    .toBe(expected);
}

// logSetAt's counterpart for a duration-tracked exercise: logs one hold at an exact number of
// seconds. Kept separate rather than overloading logSetAt because the two take different measures
// and the PR celebration copy differs -- a hold has no est. 1RM. `expectPr` insists on the card, for a hold that
// beats an earlier workout's; otherwise one is dismissed if it is there.
export async function logHoldAt(page: Page, seconds: number, { expectPr = false }: { expectPr?: boolean } = {}) {
  const setRows = page.getByText(/^Set \d+$/);
  const rowsBefore = await setRows.count();

  await setHoldSeconds(page, seconds);
  await page.getByRole('button', { name: /^(Log set|Add set to)/ }).click();

  if (expectPr) {
    await tapCelebrationAway(page);
  }

  await expect(setRows).toHaveCount(rowsBefore + 1);
  if (!expectPr) await dismissPrCelebration(page);
}

// Creates a household exercise measured in TIME rather than reps, via the same
// "+ Add your own exercise" flow as addOwnExercise plus the Reps/Time toggle.
export async function addOwnTimedExercise(page: Page, name: string) {
  await page.getByRole('button', { name: '+ Add your own exercise' }).click();
  await page.getByPlaceholder('Exercise name').fill(name);
  await page.getByRole('dialog').getByRole('radio', { name: 'Time', exact: true }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).last().click();
}

// The duplicate path through the SAME modal: when the typed name and measure already exist, the
// primary button becomes "Open <name>" and no exercise is created. Deliberately a separate helper
// rather than a flag on addOwnExercise -- a spec asserting the duplicate behaviour should fail
// loudly if the button never changed, instead of silently falling back to creating a second row.
export async function openExistingViaAddOwn(page: Page, name: string, measure: 'Reps' | 'Time' = 'Reps') {
  await page.getByRole('button', { name: '+ Add your own exercise' }).click();
  await page.getByPlaceholder('Exercise name').fill(name);
  // "Measured in" offers Weight & reps / Bodyweight / Time; a rep exercise is the first (the
  // default, and the same movement family as Bodyweight for the duplicate check).
  const option = measure === 'Time' ? 'Time' : 'Weight & reps';
  await page.getByRole('dialog').getByRole('radio', { name: option, exact: true }).check();
  await page.getByRole('dialog').getByRole('button', { name: `Open ${name}`, exact: true }).click();
}

// The heading over a new person's five starters. With Explore's workouts above them, one exercise is the other way
// to begin; where Explore has none it stands alone.
export const STARTERS_HEADING = /^(Start with one of these|Or start with one exercise)$/;

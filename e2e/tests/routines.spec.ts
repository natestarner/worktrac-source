import { test, expect } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { addExerciseToRoutine, addExercisesToRoutine, dismissPrCelebration, prCelebration, routineBuilder, routinePicker, tapLogSet, logSetButton, startNewRoutine, showMyRoutines } from './support/exercises';
import { chooseFromRoutineMenu } from './support/routineCards';

// The header's account-holder dropdown trigger shows the primary person's name too, so
// an unscoped getByRole('button', { name: /Name/ }) can match both it and that person's
// pill here -- scope to .person-pill-scroll, the row of pills itself. Not .person-pill-bar: on a
// phone that bar also ends in the account button, named "<viewer>, account menu".
function personPill(page, name: string) {
  return page.locator('.person-pill-scroll').getByRole('button', { name: new RegExp(name) });
}

test.describe('Routines', () => {
  test('create a routine, start it, and step through to completion', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jordan');

    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);

    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');

    // iOS Safari auto-zooms the page on focus for any input under 16px font-size -- lock
    // this in for both fields so a future style tweak can't reintroduce that.
    await expect(page.getByPlaceholder('Routine name (e.g. Push Day)')).toHaveCSS('font-size', '16px');
    await routineBuilder(page).getByRole('button', { name: 'Add exercises' }).click();
    await expect(routinePicker(page).getByPlaceholder('Search all exercises')).toHaveCSS('font-size', '16px');
    await routinePicker(page).getByRole('button', { name: 'Cancel', exact: true }).click();

    // Several in one trip, in the order ticked.
    await addExercisesToRoutine(page, ['Barbell Bench Press', 'Dumbbell Overhead Press']);
    await page.getByRole('button', { name: 'Save routine' }).click();

    await expect(page.getByText('Push Day')).toBeVisible();
    await expect(page.getByRole('img', { name: '2 exercises: Barbell Bench Press, Dumbbell Overhead Press' })).toBeVisible();

    await page.getByRole('button', { name: /^Start / }).click();
    await expect(page).toHaveURL(/\/app\/log/);
    await expect(page.getByText('1 of 2', { exact: true })).toBeVisible();
    await expect(logSetButton(page)).toBeVisible();

    await page.getByRole('button', { name: 'Next exercise' }).click();
    await expect(page.getByText('2 of 2', { exact: true })).toBeVisible();

    // Finishing asks rather than ending on the spot. Nothing was logged, so the question owns up
    // to both steps being skipped -- and with no workout started there is no workout to end, so
    // only the routine is offered.
    await page.getByRole('button', { name: 'End routine' }).click();
    const ask = page.getByRole('dialog', { name: 'End Push Day?' });
    await expect(ask.getByText('0 of 2 done · 2 skipped', { exact: true })).toBeVisible();
    await expect(ask.getByRole('button', { name: 'End routine & workout' })).toHaveCount(0);
    await ask.getByRole('button', { name: 'End routine', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('2 of 2', { exact: true })).toHaveCount(0);
  });

  // A routine is meant to walk you through a whole workout, and plenty of workouts cycle back to
  // the same lift (bench, row, bench). The builder used to remove an exercise from the picker the
  // moment it was added, which made that unbuildable. Nothing in the schema ever forbade it --
  // routine_exercises has no unique index on (routine_id, exercise_id) -- and the in-workout
  // stepper was already index-based, so this covers the whole path end to end.
  test('build a routine that repeats an exercise and step through every position', async ({ page, request }) => {
    await registerHousehold(page, request, 'Quinn');

    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Cycle');

    await addExerciseToRoutine(page, 'Barbell Bench Press');
    await addExerciseToRoutine(page, 'Dumbbell Overhead Press');
    // The same exercise a second time -- the chip/search row is still there to tap.
    await addExerciseToRoutine(page, 'Barbell Bench Press');

    const builder = routineBuilder(page);
    await expect(builder.getByRole('button', { name: 'Reorder: Barbell Bench Press (1 of 3)' })).toBeVisible();
    await expect(builder.getByRole('button', { name: 'Reorder: Barbell Bench Press (3 of 3)' })).toBeVisible();

    await page.getByRole('button', { name: 'Save routine' }).click();

    // Order survives the round trip, duplicate included: the routine's page lists every step (its
    // card shows each exercise once).
    await page.getByRole('button', { name: 'Cycle', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Steps' }).getByRole('listitem')).toHaveText([
      'Barbell Bench Press',
      'Dumbbell Overhead Press',
      'Barbell Bench Press',
    ]);

    await page.getByRole('button', { name: /^Start / }).click();
    await expect(page).toHaveURL(/\/app\/log/);
    await expect(page.getByText('1 of 3', { exact: true })).toBeVisible();

    // Log at position 1, walk to position 3 (the same exercise again), and log there too. Both
    // sets belong to one exercise in one session, so the second position resumes the first's list
    // rather than starting a fresh one -- that is the point of cycling back.
    await tapLogSet(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
    await prCelebration(page).click({ force: true }); // dismiss (scrim click)

    await page.getByRole('button', { name: 'Next exercise' }).click();
    await expect(page.getByText('2 of 3', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Next exercise' }).click();
    await expect(page.getByText('3 of 3', { exact: true })).toBeVisible();

    // Each bench position is done on its own account (a set was logged AT it): the set logged at
    // position 1 does not make position 3 done, and the press between them was passed over.
    const pills = page.getByTestId('routine-pills');
    await expect(pills.getByRole('button', { name: 'Barbell Bench Press, done', exact: true })).toHaveCount(1);
    await expect(pills.getByRole('button', { name: 'Dumbbell Overhead Press, skipped', exact: true })).toBeVisible();

    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 2', { exact: true })).toBeVisible();

    // Finishing mid-workout offers all three answers. Ending both is the
    // End workout tap itself. A one-person household is then asked who else trains with them on
    // "Workout done", as after any workout, and the bar is gone.
    await page.getByRole('button', { name: 'End routine' }).click();
    const ask = page.getByRole('dialog', { name: 'End Cycle?' });
    await expect(ask.getByText('2 of 3 done · 1 skipped · 1st time', { exact: true })).toBeVisible();
    await expect(ask.getByText('Your workout keeps going until you end it.', { exact: true })).toBeVisible();
    await expect(ask.getByRole('button', { name: 'End routine only' })).toBeVisible();
    await expect(ask.getByRole('button', { name: 'Back to routine' })).toBeVisible();
    await ask.getByRole('button', { name: 'End routine & workout' }).click();
    await expect(page.getByRole('dialog', { name: 'Workout done' })).toBeVisible();
    await expect(page.getByText('Workout in progress')).toHaveCount(0);
  });

  // The grip handle's arrow-key path is covered in RoutineBuilder.test.jsx -- jsdom never lays
  // out real geometry, so it can't drive dnd-kit's PointerSensor. This is the one place an actual
  // pointer drag is exercised, in a real browser with real layout.
  test('drag a grip handle to reorder exercises, and the new order survives the save', async ({ page, request, isMobile }) => {
    // Driven with a mouse drag, which mobile WebKit's touch emulation does not deliver to dnd-kit's
    // pointer sensor. A touch-driven drag needs its own harness; until then, desktop only.
    test.skip(isMobile, 'mouse-driven dnd-kit drag; touch drag needs its own harness');
    await registerHousehold(page, request, 'Avery');

    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Drag Day');

    await addExerciseToRoutine(page, 'Barbell Bench Press');
    await addExerciseToRoutine(page, 'Dumbbell Overhead Press');
    await addExerciseToRoutine(page, 'Barbell Back Squat');

    const dialog = routineBuilder(page);
    await expect(dialog.getByRole('button', { name: 'Reorder: Barbell Bench Press (1 of 3)' })).toBeVisible();

    // Drag the first row's handle down onto the third row -- past the second row on the way,
    // which is the point: dnd-kit only commits a reorder on drop, so passing over row 2 en route
    // must not leave it there.
    const sourceHandle = dialog.getByRole('button', { name: 'Reorder: Barbell Bench Press (1 of 3)' });
    const targetHandle = dialog.getByRole('button', { name: 'Reorder: Barbell Back Squat (3 of 3)' });
    const sourceBox = await sourceHandle.boundingBox();
    const targetBox = await targetHandle.boundingBox();
    if (!sourceBox || !targetBox) throw new Error('Grip handle has no layout box');

    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 12 });
    await page.mouse.up();
    // A real drag ends with a real hand lifting off and moving elsewhere before the next tap --
    // Playwright's scripted mouse.up() -> click() has no equivalent pause. Give the page one
    // settle window before the very next interaction.
    await page.waitForTimeout(300);

    // Bench Press dropped onto Squat's slot -> Overhead Press and Squat both shift up one.
    await expect(dialog.getByRole('button', { name: 'Reorder: Dumbbell Overhead Press (1 of 3)' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Reorder: Barbell Back Squat (2 of 3)' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Reorder: Barbell Bench Press (3 of 3)' })).toBeVisible();

    await page.getByRole('button', { name: 'Save routine' }).click();
    await expect(
      page.getByRole('img', { name: '3 exercises: Dumbbell Overhead Press, Barbell Back Squat, Barbell Bench Press' }),
    ).toBeVisible();
  });

  // A compact row (the builder hand-off, Dec 2026): grip, picture, name, chevron, on one line at
  // phone and tablet width. Everything but the grip is one button that opens the step's sheet, and
  // Remove lives in that sheet, not on the row. Asserted as structure, never as "this text fits"
  // -- text fit depends on the runner's fonts.
  for (const viewport of [{ width: 375, height: 812 }, { width: 820, height: 1180 }]) {
    test(`at ${viewport.width}px, a routine row is grip, picture, name -- one tap opens the step`, async ({ page, request }) => {
      await page.setViewportSize(viewport);
      await registerHousehold(page, request, 'Casey');

      await page.getByRole('link', { name: 'Routines' }).click();
      await startNewRoutine(page);
      await addExerciseToRoutine(page, 'Dumbbell Overhead Press');

      const builder = routineBuilder(page);
      const grip = builder.getByRole('button', { name: 'Reorder: Dumbbell Overhead Press (1 of 1)' });
      const details = builder.getByRole('button', { name: 'Details: Dumbbell Overhead Press (1 of 1)' });
      const name = builder.getByText('Dumbbell Overhead Press', { exact: true });
      // The exercise's picture (decoration, aria-hidden), drawn for a library exercise.
      const picture = builder.locator('li.routine-step .exercise-thumb');
      await expect(picture).toHaveAttribute('data-thumb', 'image');
      await expect(builder.getByRole('button', { name: /^Remove: / })).toHaveCount(0);
      await expect(builder.getByLabel(/Target weight|Target reps/)).toHaveCount(0);

      const gripBox = await grip.boundingBox();
      const detailsBox = await details.boundingBox();
      const nameBox = await name.boundingBox();
      const pictureBox = await picture.boundingBox();
      if (!gripBox || !detailsBox || !nameBox || !pictureBox) throw new Error('Routine row controls have no layout box');

      // Grip, then picture, then name, left to right; the picture no taller than the grip.
      expect(pictureBox.x).toBeGreaterThanOrEqual(gripBox.x + gripBox.width);
      expect(nameBox.x).toBeGreaterThanOrEqual(pictureBox.x + pictureBox.width);
      expect(pictureBox.height).toBeLessThanOrEqual(gripBox.height);
      // Same line: the picture's vertical centre falls inside the grip's own height.
      const pictureCentreY = pictureBox.y + pictureBox.height / 2;
      expect(pictureCentreY).toBeGreaterThan(gripBox.y);
      expect(pictureCentreY).toBeLessThan(gripBox.y + gripBox.height);
      // The one button holds the picture and the name, out to the row's end.
      expect(detailsBox.x).toBeLessThanOrEqual(pictureBox.x);
      expect(detailsBox.x + detailsBox.width).toBeGreaterThanOrEqual(nameBox.x + nameBox.width);

      // Remove is in the step's sheet, and Undo brings the step back.
      await details.click();
      await page.getByRole('dialog').getByRole('button', { name: 'Remove: Dumbbell Overhead Press (1 of 1)' }).click();
      await expect(grip).toHaveCount(0);
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(grip).toBeVisible();
    });
  }

  // Bailing out of a routine partway through. The only exit used to be "Finish routine", which
  // appears on the LAST step alone -- so leaving a 3-exercise routine at step 1 meant stepping
  // through the other two, or scrubbing the pill strip to its end and tapping in. This asserts
  // the exit is reachable from the FIRST step, which is what makes it an early exit at all.
  test('end a routine early, from the first exercise, without stepping to the end', async ({ page, request }) => {
    await registerHousehold(page, request, 'Riley');

    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Long Day');
    await addExerciseToRoutine(page, 'Barbell Bench Press');
    await addExerciseToRoutine(page, 'Dumbbell Overhead Press');
    await addExerciseToRoutine(page, 'Barbell Back Squat');
    await page.getByRole('button', { name: 'Save routine' }).click();

    await page.getByRole('button', { name: /^Start / }).click();
    await expect(page).toHaveURL(/\/app\/log/);
    await expect(page.getByText('1 of 3', { exact: true })).toBeVisible();

    // The point of the whole change: at step 1 there is no "Finish routine" anywhere, and there
    // does not need to be.
    await expect(page.getByRole('button', { name: 'Finish routine' })).toHaveCount(0);
    await page.getByRole('button', { name: 'End routine' }).click();

    // It asks the same question as finishing. Back to routine changes nothing; with no workout
    // started yet, End routine is the only ending on offer.
    const ask = page.getByRole('dialog', { name: 'End Long Day?' });
    await expect(ask.getByText('0 of 3 done', { exact: true })).toBeVisible();
    await ask.getByRole('button', { name: 'Back to routine' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('1 of 3', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'End routine' }).click();
    await ask.getByRole('button', { name: 'End routine', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('1 of 3', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'End routine' })).toHaveCount(0);

    // Ending the routine is not ending the workout, and it doesn't yank you off the exercise you
    // were on -- the set logger is still right there to keep using off-script.
    await expect(logSetButton(page)).toBeVisible();
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();

    // And the routine is restartable from the picker, so ending early costs nothing permanent.
    // The picker's quick-start list is itself the proof the routine really ended: ExercisePicker
    // renders it only when NO routine is active (`showRoutineQuickStart`), and it's suppressed for
    // the entire life of one. Each is a routine card: its name opens the routine's page, and Start
    // is "Start <name>".
    await page.getByRole('button', { name: '← Log' }).click();
    await expect(page.getByText('Start a routine', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Long Day', exact: true })).toBeVisible();
  });

  // Building a routine is a page, and its work is a per-person draft (AppStateContext's
  // routineDraft): leaving for another tab keeps it, the Routines list offers it back, and Discard
  // asks first. The reload half is parity-routine-builder.spec.ts.
  test('a half-built routine survives leaving for another tab, and Discard asks first', async ({ page, request }) => {
    // The builder is a full page (no tab bar), so it is left by browser Back before the tab trip.
    await registerHousehold(page, request, 'Gray');

    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Zorp Leg Day');
    // A full page, like the Log search: no tab bar under the builder (lower test pass, Dec 4).
    await expect(page.getByRole('link', { name: 'History' })).toBeHidden();
    await addExerciseToRoutine(page, 'Barbell Back Squat');

    await page.goBack();
    await page.getByRole('link', { name: 'History' }).click();
    await page.getByRole('link', { name: 'Routines' }).click();
    const card = page.getByRole('region', { name: 'Unsaved routine' });
    await expect(card.getByText('Unsaved changes', { exact: true })).toBeVisible();
    await card.getByRole('button', { name: 'Continue: Zorp Leg Day' }).click();
    await expect(page.getByPlaceholder('Routine name (e.g. Push Day)')).toHaveValue('Zorp Leg Day');
    await expect(routineBuilder(page).getByRole('button', { name: 'Reorder: Barbell Back Squat (1 of 1)' })).toBeVisible();

    // Cancel with changes leaves without asking and keeps them (Duet loop 5, N20): the list offers
    // them again, and Discard there is the one way to throw them away.
    await routineBuilder(page).getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page).toHaveURL(/\/app\/routines$/);
    await expect(page.getByRole('dialog', { name: 'Discard changes?' })).toHaveCount(0);
    await expect(card.getByText('Zorp Leg Day', { exact: true })).toBeVisible();

    await card.getByRole('button', { name: 'Discard', exact: true }).click();
    await page.getByRole('dialog', { name: 'Discard changes?' }).getByRole('button', { name: 'Discard', exact: true }).click();
    await expect(card).toHaveCount(0);
    await showMyRoutines(page);
    await expect(page.getByText('No routines yet.')).toBeVisible();
  });

  // Copy to... lists the routine's own person too, so a one-person household has it as well: a
  // second copy to change without rebuilding the first. It is named the way file copies are,
  // "Zorp Push (copy)", so the two can be told apart in the list.
  test('copy a routine to yourself for a second copy to change', async ({ page, request }) => {
    await registerHousehold(page, request, 'Morgan');

    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Zorp Push');
    await addExerciseToRoutine(page, 'Barbell Bench Press');
    await page.getByRole('button', { name: 'Save routine' }).click();
    await expect(page.getByText('Zorp Push', { exact: true })).toHaveCount(1);

    await chooseFromRoutineMenu(page, 'Zorp Push', 'Copy to…');
    const morgan = page.getByRole('checkbox', { name: 'Morgan' });
    await expect(morgan).toHaveAccessibleDescription('Another copy in this list');
    await morgan.check();
    await page.getByRole('dialog').getByRole('button', { name: 'Copy', exact: true }).click();
    await expect(page.getByText('Copied "Zorp Push" to Morgan', { exact: true })).toBeVisible();
    await expect(page.getByText('Zorp Push (copy)', { exact: true })).toBeVisible();
    await expect(page.getByText('Zorp Push', { exact: true })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^Start / })).toHaveCount(2);
  });

  // The add screen's field has a clear X (SearchInput): it empties the search, keeps what was
  // ticked, and leaves the focus in the field so the next search can be typed straight away.
  test('the add screen clears its search with the X', async ({ page, request }) => {
    await registerHousehold(page, request, 'Morgan');
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await routineBuilder(page).getByRole('button', { name: 'Add exercises' }).click();

    const picker = routinePicker(page);
    const field = picker.getByPlaceholder('Search all exercises');
    await expect(picker.getByRole('button', { name: 'Clear search' })).toHaveCount(0);
    await field.fill('Barbell Bench Press');
    const bench = picker.getByRole('button', { name: 'Barbell Bench Press', exact: true });
    await bench.click();
    await expect(bench).toHaveAttribute('aria-pressed', 'true');

    await field.focus();
    await picker.getByRole('button', { name: 'Clear search' }).click();
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();
    await expect(picker.getByRole('button', { name: 'Clear search' })).toHaveCount(0);
    await expect(picker.getByRole('button', { name: 'Add 1 to the routine' })).toBeVisible();
  });

  test('copy a routine to another person and it appears independently in their routine list', async ({ page, request }) => {
    await registerHousehold(page, request, 'Jordan');

    await page.getByRole('button', { name: '+ Add person' }).click();
    await page.getByPlaceholder('Name', { exact: true }).fill('Sam');
    await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();

    await personPill(page, 'Jordan').click();
    await page.getByRole('link', { name: 'Routines' }).click();
    await startNewRoutine(page);
    await page.getByPlaceholder('Routine name (e.g. Push Day)').fill('Push Day');
    await addExerciseToRoutine(page, 'Barbell Bench Press');
    await page.getByRole('button', { name: 'Save routine' }).click();
    await expect(page.getByText('Push Day', { exact: true })).toBeVisible();

    await chooseFromRoutineMenu(page, 'Push Day', 'Copy to…');
    await page.getByRole('checkbox', { name: 'Sam' }).check();
    await page.getByRole('dialog').getByRole('button', { name: 'Copy', exact: true }).click();
    await expect(page.getByText(/Copied.*Sam/)).toBeVisible();

    await personPill(page, 'Sam').click();
    await page.getByRole('link', { name: 'Routines' }).click();
    await expect(page.getByText('Push Day', { exact: true })).toBeVisible();
    await expect(page.getByRole('img', { name: '1 exercise: Barbell Bench Press' })).toBeVisible();

    // Independence: deleting Jordan's original doesn't touch Sam's copy.
    await personPill(page, 'Jordan').click();
    await page.getByRole('link', { name: 'Routines' }).click();
    await chooseFromRoutineMenu(page, 'Push Day', 'Delete');
    await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
    // exact: true -- a plain substring match also catches the still-fading toast
    // ("Copied "Push Day" to Sam") and the confirm dialog's own message
    // title ("Delete "Push Day"?"), both of which legitimately contain this text.
    await expect(page.getByText('Push Day', { exact: true })).not.toBeVisible();

    await personPill(page, 'Sam').click();
    await page.getByRole('link', { name: 'Routines' }).click();
    await expect(page.getByText('Push Day', { exact: true })).toBeVisible();
  });
});

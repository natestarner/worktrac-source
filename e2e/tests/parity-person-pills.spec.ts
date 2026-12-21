import { expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, pickExercise, tapLogSet } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';
import { addPerson } from './support/people';

// The person pills (Duet loop 4): each person's circle is their own color, the selected pill is
// raised, and another person's open workout and rest show on their pill while someone else holds the
// device. All of it is client state (the live session, which a queued set seeds, and UIContext's rest
// timer), so it reads the same with no signal as online.

function pills(page: Page) {
  return page.locator('.person-pill-bar');
}

function pill(page: Page, name: string) {
  return pills(page).getByRole('button', { name: new RegExp(`\\b${name}\\b`) });
}

forEachConnectivityMode<void>('the person pills show who is selected, and the others\u2019 workouts, in every mode', {
  async setup(page, request) {
    await registerHousehold(page, request, 'Nate');
    await addPerson(page, 'Sam'); // adding a person switches to them
    await pill(page, 'Nate').click();
    await expect(pill(page, 'Nate')).toHaveAttribute('aria-pressed', 'true');
  },

  async act(page) {
    // Nate logs a set, then hands the device to Sam.
    await pickExercise(page, 'Barbell Bench Press');
    await tapLogSet(page);
    await dismissPrCelebration(page); // a first set's card covers the page until dismissed
    await pill(page, 'Sam').click();
  },

  // Mode-independent: this IS the parity claim.
  async assert(page) {
    await expect(pill(page, 'Sam')).toHaveAttribute('aria-pressed', 'true');
    await expect(pill(page, 'Nate')).toHaveAttribute('aria-pressed', 'false');
    await expect(pill(page, 'Sam')).toHaveClass(/person-pill--on/);
    // Nate's workout and rest stay on his pill.
    await expect(pill(page, 'Nate')).toHaveAccessibleName(/^Resting Nate Workout in progress$/);
    // Each circle is that person's own color.
    const colors = await pills(page)
      .locator('.person-pill-avatar')
      .evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor));
    expect(colors).toHaveLength(2);
    expect(colors[0]).not.toBe(colors[1]);
  },
});

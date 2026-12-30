import { expect, Page } from '@playwright/test';

// The end of a timed routine: one page with the workout's card (components/timed/TimedFinish.jsx), and behind its
// "Log reps", "Review" or "Add weights" the numbers about to be saved (TimedReview.jsx), whose Done goes back to it.
export const finishPage = (page: Page) => page.getByRole('region', { name: 'Routine finished' });
export const numbersPage = (page: Page) => page.getByRole('region', { name: 'Routine review' });

export async function openNumbers(page: Page) {
  await finishPage(page).getByRole('button', { name: /^(Log reps|Review|Add weights)$/ }).click();
  await expect(numbersPage(page)).toBeVisible();
}

export async function closeNumbers(page: Page) {
  await numbersPage(page).getByRole('button', { name: 'Done', exact: true }).click();
  await expect(finishPage(page)).toBeVisible();
}

// Done saves it, and ends the workout it is in.
export async function finishRoutine(page: Page) {
  await finishPage(page).getByRole('button', { name: 'Done', exact: true }).click();
  await expect(finishPage(page)).toHaveCount(0);
}

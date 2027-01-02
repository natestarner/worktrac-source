import { test, expect, type Page } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, endWorkout, logSetButton, pickExercise, searchTrigger, setStepperPair } from './support/exercises';
import { API_ONLY, failNetwork } from './support/faults';
import { outboxCountText, waitForOutboxDrain, waitForOutboxPersist } from './support/offline';

// Every change made with no signal is kept on the device in a record of its own, so nothing that happens to the
// others can lose it (docs/architecture/offline-reference.md, "The durable outbox").
const EXERCISE = 'Barbell Bench Press';
const setRow = (page: Page, text: string) => page.locator('#main-content').getByText(text, { exact: true });

async function log(page: Page, weight: number, reps: number) {
  await setStepperPair(page, weight, reps);
  await logSetButton(page).click();
  await expect(setRow(page, `${weight} lb × ${reps}`)).toBeVisible();
  await dismissPrCelebration(page);
}

// From the server, by a page with nothing of its own waiting.
async function expectSaved(page: Page, sets: string[]) {
  await waitForOutboxDrain(page);
  await waitForOutboxPersist(page, 0);
  await page.reload();
  await expect(logSetButton(page)).toBeVisible();
  for (const set of sets) await expect(setRow(page, set)).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(sets.length);
}

test('sets logged with no signal in two tabs are all saved, after both were closed', async ({ page, request, context }) => {
  await registerHousehold(page, request, 'Casey');
  const other = await context.newPage();
  await other.goto('/app/log');
  // Open before the first tab picks: a tab that opens later opens on that exercise, with no search to pick from.
  await expect(searchTrigger(other)).toBeVisible();
  for (const tab of [page, other]) {
    await pickExercise(tab, EXERCISE);
    await failNetwork(tab, API_ONLY);
  }
  await log(page, 101, 5);
  await log(other, 201, 6);
  await log(page, 102, 5);
  await log(other, 202, 6);
  await waitForOutboxPersist(page, 4);
  await page.close();
  await other.close();

  const later = await context.newPage();
  await later.goto('/app/log'); // opens on the exercise the sets were for
  await expectSaved(later, ['101 lb × 5', '102 lb × 5', '201 lb × 6', '202 lb × 6']);
});

test('a set discarded while it waited stays gone, and the one beside it is saved', async ({ page, request }) => {
  await registerHousehold(page, request, 'Casey');
  await pickExercise(page, EXERCISE);
  const outage = await failNetwork(page, API_ONLY);
  await log(page, 101, 5);
  await log(page, 102, 5);
  await outboxCountText(page, 2).click();
  await page.getByRole('button', { name: /^Discard/ }).first().click();
  await page.getByRole('alertdialog').or(page.getByRole('dialog')).last().getByRole('button', { name: /Discard/ }).last().click();
  await waitForOutboxPersist(page, 1);
  await page.reload();
  await waitForOutboxPersist(page, 1);
  outage.stop();
  await page.reload();
  await waitForOutboxDrain(page);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(1);
});

// An App Store app updates when its owner updates it, so this can meet any build from here on.
test('sets left waiting by a build up to 2.5, all in one list, are saved once', async ({ page, request }) => {
  await registerHousehold(page, request, 'Casey');
  await pickExercise(page, EXERCISE);
  const outage = await failNetwork(page, API_ONLY);
  await log(page, 101, 5);
  await log(page, 102, 6);
  await log(page, 103, 7);
  await waitForOutboxPersist(page, 3);
  await page.route('**/*', (route) => route.abort()); // nothing of this page's own is sent any more
  await page.evaluate(leaveAsOneList);
  await page.unrouteAll();
  outage.stop();
  await page.reload();
  await expectSaved(page, ['101 lb × 5', '102 lb × 6', '103 lb × 7']);
});

// Turns the records into what an older build kept: one value, under the login's own key, with no names.
function leaveAsOneList() {
  return new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('keyval-store');
    open.onsuccess = () => {
      const transaction = open.result.transaction('keyval', 'readwrite');
      const store = transaction.objectStore('keyval');
      const range = IDBKeyRange.bound('worktrac-write:', 'worktrac-write;');
      const keys = store.getAllKeys(range);
      const writes = store.getAll(range);
      writes.onsuccess = () => {
        const [, account, login] = String(keys.result[0]).split(':');
        writes.result.forEach((write) => delete write.state.variables.writeId);
        store.delete(range);
        store.put({ mutations: writes.result, queries: [] }, `worktrac-outbox:${account}:${login}`);
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    };
  });
}

// "The message needs to stand out a bit more, so the user knows it is not yet synced and only on the phone" (Nate,
// 2026-12-31). These pages used to say nothing was ever logged.
test('a first workout finished with no signal is on every page as not synced yet, then simply there', async ({ page, request }) => {
  await registerHousehold(page, request, 'Casey');
  const tab = (name: string) => page.getByLabel('Sections').getByRole('link', { name }).click();
  // Read once with signal, as somebody new does; what this device has never read says it needs a connection.
  await tab('History');
  await expect(page.getByText('No workouts logged yet for Casey.')).toBeVisible();
  await tab('Log');
  await pickExercise(page, EXERCISE);
  const outage = await failNetwork(page, API_ONLY);
  await log(page, 101, 5);
  await log(page, 102, 5);
  await endWorkout(page);

  const band = page.getByRole('status').filter({ hasText: 'Not synced yet' });
  await tab('History');
  await expect(page.getByRole('heading', { name: '1 workout waiting to sync' })).toBeVisible();
  await expect(band).toContainText('only on this');
  await expect(page.locator('.waiting-workouts li')).toContainText(`${EXERCISE}Today, `);
  await expect(page.getByText('No workouts logged yet for Casey.')).toHaveCount(0);
  await tab('PRs');
  await expect(page.getByRole('heading', { name: 'Your first PRs are on their way' })).toBeVisible();
  await expect(band).toBeVisible();
  await tab('Trends');
  await expect(page.getByText('1 workout today.')).toBeVisible();
  await expect(band).toBeVisible();

  await outage.stop();
  await waitForOutboxDrain(page);
  await expect(band).toHaveCount(0);
  await tab('History');
  await expect(page.getByRole('main')).toContainText('101lb×5');
  await expect(band).toHaveCount(0);
});

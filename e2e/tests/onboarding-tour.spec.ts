import { Page, test, expect } from '@playwright/test';
import { leaveAccountPages } from './support/accountPages';
import { registerHousehold } from './support/auth';
import { pickExercise, searchFor, searchTrigger } from './support/exercises';

// The first-run guided tour. Full design: the plan at
// C:\Users\natha\.claude\plans\when-a-user-logs-steady-giraffe.md (components/onboarding/).
//
// registerHousehold's own dismissal of the welcome modal is what every OTHER spec in this suite
// relies on -- this file is the one place that deliberately keeps it (`keepWelcome: true`) to
// exercise the modal and the tour it launches.

// Anchor selectors, pinned as literals rather than imported from the frontend source -- same
// reasoning as HelpTab.test.jsx pinning its own SECTION_IDS: a derived list would agree with any
// rename instead of catching it. Kept in one place here so a real drift shows up as EVERY test in
// this file failing at once, not one at a time.
const ANCHOR = {
  logTab: '[data-tour-anchor="log-tab"]',
  peopleBar: '[data-tour-anchor="people-bar"]',
  exerciseSearch: '[data-tour-anchor="exercise-search"]',
  addExercise: '[data-tour-anchor="add-exercise"]',
  setEntry: '[data-tour-anchor="set-entry"]',
  customizeExercise: '[data-tour-anchor="customize-exercise"]',
  routines: '[data-tour-anchor="routines"]',
  accountMenu: '[data-tour-anchor="account-menu"]',
};

// Title + anchor for each of the eight steps, in order.
const STEPS: Array<{ title: string; anchor: string }> = [
  { title: 'Everything starts on the Log tab', anchor: ANCHOR.logTab },
  { title: 'Everyone on one account', anchor: ANCHOR.peopleBar },
  { title: 'Search the whole library', anchor: ANCHOR.exerciseSearch },
  { title: 'Your gym\u2019s odd machine', anchor: ANCHOR.addExercise },
  { title: 'Log each set', anchor: ANCHOR.setEntry },
  { title: 'Make it yours', anchor: ANCHOR.customizeExercise },
  { title: 'Follow a plan, or make your own', anchor: ANCHOR.routines },
  { title: 'Settings and help live here', anchor: ANCHOR.accountMenu },
];

async function dismissWelcomeAndSearch(page: Page) {
  await page.getByRole('button', { name: 'Let’s go' }).click();
  await expect(page.getByRole('dialog', { name: 'Welcome to Huddle' })).toBeHidden();
}

async function openHelp(page: Page) {
  await page.locator('.account-menu').getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Help' }).click();
  await expect(page).toHaveURL(/\/app\/help/);
}

async function clickContinue(page: Page) {
  await page.getByRole('button', { name: 'Continue' }).click();
}

async function expectStep(page: Page, index: number) {
  await expect(page.getByText(`Step ${index + 1} of 8`)).toBeVisible();
  await expect(page.getByText(STEPS[index].title, { exact: true })).toBeVisible();
}

// Containment, not equality -- the spotlight is the anchor inflated by SPOTLIGHT_PADDING, and an
// exact number here would pin that design choice instead of the contract ("the tour is pointing
// at the right control"). Polled because the spotlight's position transitions (--dur-slow) rather
// than snapping.
async function expectSpotlightContainsAnchor(page: Page, anchorSelector: string) {
  const anchor = page.locator(anchorSelector).first();
  await expect(anchor).toBeVisible();
  await expect
    .poll(async () => {
      const anchorBox = await anchor.boundingBox();
      const spotlightBox = await page.locator('.tour-spotlight').boundingBox();
      if (!anchorBox || !spotlightBox) return false;
      const slack = 1; // sub-pixel rounding
      return (
        spotlightBox.x <= anchorBox.x + slack &&
        spotlightBox.y <= anchorBox.y + slack &&
        spotlightBox.x + spotlightBox.width >= anchorBox.x + anchorBox.width - slack &&
        spotlightBox.y + spotlightBox.height >= anchorBox.y + anchorBox.height - slack
      );
    })
    .toBe(true);
}

test.describe('Welcome modal', () => {
  test('appears once on a fresh account, and Let’s go dismisses it for good', async ({ page, request }) => {
    await registerHousehold(page, request, 'Ellis', { keepWelcome: true });

    const modal = page.getByRole('dialog', { name: 'Welcome to Huddle' });
    await expect(modal).toBeVisible();
    await expect(page.getByText(/Help/)).toBeVisible(); // mentions it's replayable

    await page.getByRole('button', { name: 'Let’s go' }).click();
    await expect(modal).toBeHidden();

    // Proves the flag was actually CLEARED, not merely that a component unmounted -- a reload
    // re-reads it fresh.
    await page.reload();
    await expect(page).toHaveURL(/\/app\/log/);
    await expect(page.getByRole('dialog', { name: 'Welcome to Huddle' })).toBeHidden();
  });
});

test.describe('The full walk at portrait phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('Show me around walks all eight steps, genuinely arranging the app at each one', async ({ page, request }) => {
    await registerHousehold(page, request, 'Priya', { keepWelcome: true });
    await page.getByRole('button', { name: 'Show me around' }).click();

    await expectStep(page, 0);
    await expectSpotlightContainsAnchor(page, ANCHOR.logTab);

    await clickContinue(page);
    await expectStep(page, 1);
    await expectSpotlightContainsAnchor(page, ANCHOR.peopleBar);

    await clickContinue(page);
    await expectStep(page, 2);
    await expectSpotlightContainsAnchor(page, ANCHOR.exerciseSearch);

    await clickContinue(page);
    await expectStep(page, 3);
    await expectSpotlightContainsAnchor(page, ANCHOR.addExercise);

    await clickContinue(page);
    await expectStep(page, 4);
    // The app really moved: an exercise is now open behind the scrim.
    await expect(page.locator(ANCHOR.setEntry)).toBeVisible();
    await expectSpotlightContainsAnchor(page, ANCHOR.setEntry);

    await clickContinue(page);
    await expectStep(page, 5);
    await expectSpotlightContainsAnchor(page, ANCHOR.customizeExercise);

    await clickContinue(page);
    await expectStep(page, 6);
    await expect(page).toHaveURL(/\/app\/routines/);
    await expectSpotlightContainsAnchor(page, ANCHOR.routines);

    await clickContinue(page);
    await expectStep(page, 7);
    await expect(page).toHaveURL(/\/app\/log/);
    await expect(searchTrigger(page)).toBeVisible(); // back on the picker
    await expectSpotlightContainsAnchor(page, ANCHOR.accountMenu);

    await page.getByRole('button', { name: 'Got it' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  // The dimmed app takes no taps, the working "Log set" under it included (the tour's sample weight, TOUR_SAMPLE_DRAFT,
  // makes it one), nor does the hole over the steppers.
  test('the overlay blocks the app -- tapping what is under it at step 5 changes and logs nothing', async ({ page, request }) => {
    await registerHousehold(page, request, 'Marguerite', { keepWelcome: true });
    await page.getByRole('button', { name: 'Show me around' }).click();
    for (let i = 0; i < 4; i++) await clickContinue(page);
    await expectStep(page, 4);
    const logSet = page.locator('.log-set-button');
    await expect(logSet).toHaveText(/^Log set/);
    await expect(logSet).toBeEnabled();
    const weight = page.getByRole('textbox', { name: 'Weight (lb)', includeHidden: true });
    await expect(weight).toHaveValue('95');

    for (const under of [logSet, page.locator('.stepper-pair').getByRole('button', { includeHidden: true }).first()]) {
      const box = (await under.boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    }

    await expect(weight).toHaveValue('95');
    await expect(page.getByText(/^Set \d+$/)).toHaveCount(0);
    await expectStep(page, 4); // the tour itself is unaffected -- still on the same step

    // Leaving the tour takes the sample away: the person's own (blank) draft is back.
    await page.getByRole('button', { name: 'Skip tour' }).click();
    await searchFor(page, 'Barbell Back Squat');
    await page.getByRole('button', { name: 'Barbell Back Squat', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Enter a weight' })).toBeDisabled();
    await expect(page.getByRole('textbox', { name: 'Weight (lb)' })).toHaveValue('');
  });
});

// The tightest, and the two wide layouts -- see the plan's layout section for why 1440x900 (a
// LAPTOP) lands in the same two-column middle row as a landscape phone, and why full-screen
// desktop is the one case the app's single breakpoint MISSES.
const GEOMETRY_VIEWPORTS = [
  { name: 'smallest phone', width: 320, height: 568 },
  { name: 'landscape phone', width: 844, height: 390 },
  { name: 'laptop', width: 1440, height: 900 },
  { name: 'full-screen desktop', width: 1920, height: 1080 },
];

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

for (const viewport of GEOMETRY_VIEWPORTS) {
  test.describe(`Geometry at ${viewport.name} (${viewport.width}x${viewport.height})`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test('the card stays fully on screen and never overlaps the chrome or the session bar', async ({ page, request }) => {
      await registerHousehold(page, request, `Geo${viewport.width}`, { keepWelcome: true });
      await page.getByRole('button', { name: 'Show me around' }).click();

      for (let i = 0; i < STEPS.length; i++) {
        if (i > 0) await clickContinue(page);
        await expectStep(page, i);

        await expect
          .poll(async () => {
            const card = await page.getByRole('dialog').boundingBox();
            if (!card) return 'no card box';
            if (card.x < 0 || card.y < 0 || card.x + card.width > viewport.width || card.y + card.height > viewport.height) {
              return 'card off-screen';
            }
            const chrome = await page.locator('.app-chrome').boundingBox();
            if (chrome && boxesOverlap(card, chrome)) return 'overlaps chrome';
            const sessionBarCount = await page.locator('.session-bar').count();
            if (sessionBarCount > 0) {
              const sessionBar = await page.locator('.session-bar').boundingBox();
              if (sessionBar && boxesOverlap(card, sessionBar)) return 'overlaps session bar';
            }
            // The point of a step is what it points at: the card may touch the hole's padding, never the thing.
            const anchor = await page.locator(STEPS[i].anchor).first().boundingBox();
            if (anchor && boxesOverlap(card, anchor)) return 'covers what it explains';
            return 'ok';
          })
          .toBe('ok');
      }

      await page.getByRole('button', { name: 'Got it' }).click();
    });
  });
}

test.describe('Escape skips and restores', () => {
  // An exercise open when the tour starts must reopen after Escape, even though
  // the tour's own arrange-effect calls backToPicker() internally for steps 1-4.
  test('restores the exercise that was open when the tour started', async ({ page, request }) => {
    await registerHousehold(page, request, 'Thaddeus', { keepWelcome: true });
    await dismissWelcomeAndSearch(page);

    await pickExercise(page, 'Barbell Bench Press');
    await expect(page.locator(ANCHOR.setEntry)).toBeVisible();

    // Reachable from any screen -- the account menu is header chrome, not tab content.
    await openHelp(page);

    await page.getByRole('button', { name: 'Take the tour' }).click();
    await clickContinue(page);
    await clickContinue(page);

    await page.keyboard.press('Escape');

    await expect(page).toHaveURL(/\/app\/help/);
    await leaveAccountPages(page);
    await expect(page.getByText('Barbell Bench Press', { exact: true })).toBeVisible();
    await expect(page.locator(ANCHOR.setEntry)).toBeVisible();
  });
});

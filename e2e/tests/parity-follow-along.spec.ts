import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { addMemberLogin, loginAs, registerHousehold, setEarlyAccess } from './support/auth';
import { addExercisesToRoutine, routineBuilder, startNewRoutine } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

// Following a family routine on your own phone (phase 6). Nate starts a timed family routine for
// himself and Sam; Sam, signed in to his own login on another device, taps Join on the routine and
// follows Nate's clock. All of that needs a connection, by design (resilience.md's register), so
// it happens in setup, online, where it is asserted too: Sam's phone shows who controls the routine
// and only Leave; Nate's shows Sam on his own phone; Leave, then Back to the routine, rejoins.
//
// The parity claim is what happens on SAM's phone after that, whatever its connection does: the
// player carries on, Leave takes him to his own review with the step he did, and saving it is the
// ordinary durable save, so his set reaches History once he is back online. Nate's device is a
// second browser context and stays online throughout.

const NAME = 'Zorp Follow';
const BENCH = 'Barbell Bench Press';
const PRESS = 'Dumbbell Overhead Press';
const ROW = 'Barbell Row';

interface State {
  nate: BrowserContext;
}

function player(page: Page) {
  return page.getByRole('region', { name: 'Routine player' });
}

async function openTab(page: Page, name: string, url: RegExp) {
  await expect(async () => {
    await page.getByLabel('Sections').getByRole('link', { name }).click();
    await expect(page).toHaveURL(url, { timeout: 2000 });
  }).toPass({ timeout: 15000 });
}

forEachConnectivityMode<State>('a routine followed on your own phone carries on, and its review saves, in every mode', {
  async setup(page, request) {
    // Two people signing up and signing in, two routines lists and a step held past its 5-second
    // floor: well past the default 60s budget before any mode is entered.
    test.setTimeout(test.info().timeout * 2);
    // Nate's device: the household, Sam, Sam's login, and the routine.
    const nate = await page.context().browser()!.newContext({ baseURL: test.info().project.use.baseURL });
    const natePage = await nate.newPage();
    const ownerEmail = await registerHousehold(natePage, request, 'Nate');
    await natePage.getByRole('button', { name: '+ Add person' }).click();
    await natePage.getByPlaceholder('Name', { exact: true }).fill('Sam');
    await natePage.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
    await expect(natePage.locator('.person-pill-scroll').getByRole('button', { name: /\bSam\b/ })).toBeVisible();
    await setEarlyAccess(request, ownerEmail, 'family_routines');
    await setEarlyAccess(request, ownerEmail, 'timed_routines');
    const sam = await addMemberLogin(natePage, request, ownerEmail, 'Sam');
    await natePage.reload();
    await natePage.locator('.person-pill-scroll').getByRole('button', { name: /\bNate\b/ }).click();

    await openTab(natePage, 'Routines', /\/app\/routines$/);
    await startNewRoutine(natePage);
    const builder = routineBuilder(natePage);
    await builder.getByPlaceholder('Routine name (e.g. Push Day)').fill(NAME);
    // Two steps that wait for Done, so nothing moves on by itself while Sam's phone is degraded.
    // The row is never reached, so Sam always leaves a routine that isn't finished. With two, a slow
    // connection kept him on the press past its first 5 seconds, which counts it as done, and the end
    // question was then rightly the finished one ("End this workout?").
    await addExercisesToRoutine(natePage, [BENCH, PRESS, ROW]);
    await builder.getByRole('switch', { name: 'Timed' }).check();
    await builder.getByRole('switch', { name: 'Family' }).check();
    await builder.getByRole('button', { name: 'Save routine' }).click();
    await expect(natePage).toHaveURL(/\/app\/routines$/);

    // Nate starts it for both of them, straight past the count-in.
    await natePage.getByRole('button', { name: /^Start / }).click();
    const ask = natePage.getByRole('dialog', { name: "Who's doing this?" });
    // Sam has his own login, so the sheet says he can follow on his own phone (Duet, Dec 17).
    await expect(ask.getByText('Can follow on their own phone.', { exact: true })).toHaveCount(1);
    await ask.getByRole('checkbox', { name: 'Sam' }).check();
    await ask.getByRole('button', { name: 'Start for 2' }).click();
    await player(natePage).getByRole('button', { name: new RegExp(`^Start now ${BENCH}`) }).click();
    await expect(player(natePage).getByRole('heading', { name: BENCH })).toBeVisible();
    // Nate's phone shows Sam from Start, before Sam has joined (Duet, Dec 17).
    await expect(player(natePage).getByText('Sam · Invited, not here yet', { exact: true })).toBeVisible({ timeout: 15000 });

    // Sam's own phone: Join on the routine opens the player in step, with only Leave.
    // Its clock runs 3 seconds behind Nate's, as two real phones' can: the review compared start times
    // across the two and never asked Sam to end his workout (Dec 2026).
    await page.addInitScript((behindMs) => {
      const RealDate = Date;
      window.Date = class extends RealDate {
        constructor(...args: []) {
          super(...((args.length ? args : [RealDate.now() - behindMs]) as []));
        }
        static now() {
          return RealDate.now() - behindMs;
        }
      } as DateConstructor;
    }, 3000);
    await loginAs(page, sam.email, sam.password);
    // The Log page offers the same Join, at its top, while the routine runs (Duet, Dec 18).
    await openTab(page, 'Log', /\/app\/log/);
    await expect(page.getByRole('button', { name: 'Join Nate on their phone' })).toBeVisible({ timeout: 20000 });
    await openTab(page, 'Routines', /\/app\/routines$/);
    await expect(page.getByText('Nate is doing this now', { exact: true })).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: 'Join Nate on their phone' }).click();
    await expect(page).toHaveURL(/\/app\/play$/);
    await expect(player(page).getByRole('heading', { name: BENCH })).toBeVisible();
    await expect(player(page).getByText('Waiting for Nate to tap Done', { exact: true })).toBeVisible();
    await expect(player(page).getByRole('button', { name: 'Leave', exact: true })).toBeVisible();
    await expect(player(page).getByRole('button', { name: 'End', exact: true })).toHaveCount(0);
    await expect(player(page).getByRole('button', { name: 'Pause' })).toHaveCount(0);

    // Nate's phone sees Sam on his own phone.
    await expect(player(natePage).getByText(/^On Sam's phone/)).toBeVisible({ timeout: 15000 });

    // Past the first step's 5 seconds, Nate taps Done: the bench counts for Sam too, on Sam's phone.
    await natePage.waitForTimeout(6000);
    await player(natePage).getByRole('button', { name: /^Done, continue to / }).click();
    await expect(player(page).getByRole('heading', { name: BENCH })).toHaveCount(0, { timeout: 15000 });

    // Leave promises a way back before saving, and the review keeps it (Duet, Dec 16): Back to the
    // routine goes through the follow page, which rejoins in step. Online only: it reads the group
    // live, and offline that page says it couldn't reach Huddle (resilience.md's register).
    await expect(player(page).getByRole('heading', { name: PRESS })).toBeVisible();
    await player(page).getByRole('button', { name: 'Leave', exact: true }).click();
    await page.getByRole('dialog', { name: `Leave ${NAME}?` }).getByRole('button', { name: 'Leave', exact: true }).click();
    const review = page.getByRole('region', { name: 'Routine review' });
    await expect(review.getByText(/^You left Nate’s routine/)).toBeVisible();
    await review.getByRole('button', { name: 'Back to the routine' }).click();
    await expect(page).toHaveURL(/\/app\/play$/);
    await expect(player(page).getByRole('heading', { name: PRESS })).toBeVisible({ timeout: 15000 });
    await expect(player(page).getByText('Waiting for Nate to tap Done', { exact: true })).toBeVisible();
    // The clock gives no instruction this phone can't follow.
    await expect(player(page).getByText('Tap Done below when you finish', { exact: true })).toHaveCount(0);

    // Sam puts the player away; the mode comes next. Minimized, the bar has no control of the
    // starter's either (its Pause did nothing; Duet, Dec 16).
    await player(page).getByRole('button', { name: 'Minimize player' }).click();
    const bar = page.getByRole('region', { name: 'Routine playing' });
    await expect(bar).toBeVisible();
    await expect(bar.getByRole('button', { name: 'Pause' })).toHaveCount(0);
    await expect(bar.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0);
    return { nate };
  },

  async navigate(page) {
    // The mini player brings it back, whatever the connection.
    await page.getByRole('region', { name: 'Routine playing' }).getByRole('button', { name: /Open player$/ }).click();
    await expect(player(page)).toBeVisible();
  },

  async act(page) {
    // Still Nate's routine on Sam's phone, and still only Leave.
    await expect(
      player(page).getByText(/^(Nate controls this routine|Waiting for Nate to tap Done)$/),
    ).toBeVisible();
    await player(page).getByRole('button', { name: 'Leave', exact: true }).click();
    await page.getByRole('dialog', { name: `Leave ${NAME}?` }).getByRole('button', { name: 'Leave', exact: true }).click();
  },

  // Mode-independent: this IS the parity claim.
  async assert(page) {
    const review = page.getByRole('region', { name: 'Routine review' });
    // Sam's own review, with the bench he did while following (never Skipped), and only Sam in it.
    await expect(review.getByRole('button', { name: new RegExp(`^${BENCH}, (?!Skipped)`) })).toBeVisible();
    await expect(review.getByText(/on their own phone/)).toHaveCount(0);
    await review.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('dialog', { name: `End ${NAME}?` }).getByRole('button', { name: 'End routine & workout' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Routine to review' })).toHaveCount(0);
  },

  // Sam's set reached the server, in Sam's own History.
  async afterReconnect(page, { nate }) {
    await openTab(page, 'History', /\/app\/history$/);
    await expect(page.getByText(NAME, { exact: false }).first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(BENCH, { exact: true }).first()).toBeVisible();
    await nate.close();
  },
});

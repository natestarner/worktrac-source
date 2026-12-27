import { CDPSession, expect, test } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, pickExercise, tapLogSet, closeSearch, searchFor } from './support/exercises';
import { forEachConnectivityMode } from './support/parity';

// PARITY spec: a workout keeps the time zone the phone was in when it started (V205), across online /
// lie-fi / hard-offline / pinned-offline from one assertion body.
//
// The set is logged in New York and the phone lands in Tokyo before anything degraded can be sent, so a zone
// read when the queue is sent, rather than at the tap, says Tokyo and fails. A second set logged in Tokyo
// joins the same workout and doesn't move it. The zone is on no screen: the export is where a person sees it.

const EXERCISE = 'Pull-up';
const travelTo = (cdp: CDPSession, timezoneId: string) => cdp.send('Emulation.setTimezoneOverride', { timezoneId });

forEachConnectivityMode<CDPSession>('a workout keeps the time zone it started in', {
  setup: async (page, request) => {
    // Playwright's own `timezoneId` can't change during a test, and a device's can.
    test.skip(page.context().browser()?.browserType().name() !== 'chromium', 'only Chromium can change its zone mid-test');
    await registerHousehold(page, request, 'Zora');
    await searchFor(page, EXERCISE);
    await expect(page.getByRole('button', { name: EXERCISE, exact: true })).toBeVisible();
    await closeSearch(page);
    return page.context().newCDPSession(page);
  },
  navigate: async (page, cdp) => {
    await travelTo(cdp, 'America/New_York');
    await pickExercise(page, EXERCISE);
  },
  act: async (page, cdp) => {
    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(page.getByText('Set 1', { exact: true })).toBeVisible();
    await travelTo(cdp, 'Asia/Tokyo');
    await tapLogSet(page);
    await dismissPrCelebration(page);
  },
  assert: async (page) => {
    await expect(page.getByText('Set 2', { exact: true })).toBeVisible();
  },
  afterReconnect: async (page) => {
    const csv = await page.evaluate(async () => {
      const { apiUrl } = await (await fetch('/config.json')).json();
      const headers = { Authorization: `Bearer ${localStorage.getItem('workout-tracker-token')}` };
      const people = await (await fetch(`${apiUrl}/api/people`, { headers })).json();
      return (await fetch(`${apiUrl}/api/people/${people[0].id}/export.csv`, { headers })).text();
    });
    const [heading, ...rows] = csv.trim().split(/\r?\n/);
    expect(heading.endsWith(',Time Zone')).toBe(true);
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.endsWith(',America/New_York')).toBe(true);
  },
});

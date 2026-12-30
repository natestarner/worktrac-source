import { test, expect } from '@playwright/test';
import { registerHousehold } from './support/auth';
import { dismissPrCelebration, pickExercise, prCelebration, tapLogSet, workoutBar } from './support/exercises';
import { appSettingRow, leaveAppSettings, openAppSetting, openAppSettingsList, setSwitch } from './support/appSettings';

// The rest timer is enabled by default and starts after every live set (see log-workout.spec.ts's
// PR-celebration test). This covers the Settings screen's rest-timer section: it is household-wide
// -- every person gets their own toggle, all shown together on one screen (not scoped to whichever
// person is currently active) -- and toggling one person's preference is persisted server-side (not
// per-device) and never affects another person's.
//
// The preference suppresses the READOUT (the session bar's timer slot and the person pill's ring),
// never the session bar itself: someone who has switched their rest timer off still has a workout
// to end.
function restReadout(page) {
  return page.getByRole('img', { name: /^Rest [0-9]/ });
}

test.describe('Rest timer setting', () => {
  test('turning the rest timer off hides it, turning it back on restores it', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');
    await pickExercise(page, 'Barbell Bench Press');

    await tapLogSet(page);
    await expect(prCelebration(page)).toBeVisible();
    await prCelebration(page).click({ force: true }); // dismiss (scrim click)
    await expect(restReadout(page)).toBeVisible();

    await openAppSetting(page, 'Rest timer');
    await setSwitch(page, 'Rest timer for Nate', false);
    await leaveAppSettings(page);

    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(restReadout(page)).toHaveCount(0);
    // The bar itself stays -- only the timer slot inside it is suppressed.
    await expect(workoutBar(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'End workout' })).toBeVisible();

    await openAppSetting(page, 'Rest timer');
    await setSwitch(page, 'Rest timer for Nate', true);
    await leaveAppSettings(page);

    await tapLogSet(page);
    await dismissPrCelebration(page);
    await expect(restReadout(page)).toBeVisible();
  });

  test('every person on the account gets their own toggle, shown together on one screen', async ({ page, request }) => {
    await registerHousehold(page, request, 'Nate');

    await page.getByRole('button', { name: '+ Add person' }).click();
    await page.getByPlaceholder('Name', { exact: true }).fill('Sam');
    await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();

    // Settings shows a toggle for BOTH people at once -- no need to switch the active
    // person to configure someone else's preference.
    await openAppSettingsList(page);
    await expect(appSettingRow(page, 'Rest timer')).toContainText('On for everyone');
    await appSettingRow(page, 'Rest timer').click();
    const nate = page.getByRole('switch', { name: 'Rest timer for Nate', exact: true });
    const sam = page.getByRole('switch', { name: 'Rest timer for Sam', exact: true });
    await expect(nate).toHaveAttribute('aria-checked', 'true');
    await expect(sam).toHaveAttribute('aria-checked', 'true');

    // Turning Sam's off must not affect Nate's.
    await setSwitch(page, 'Rest timer for Sam', false);
    await expect(nate).toHaveAttribute('aria-checked', 'true');
    await leaveAppSettings(page);

    // Confirmed server-side, not per-device: reloading the app keeps Sam's preference off
    // and Nate's on.
    await page.reload();
    await openAppSettingsList(page);
    await expect(appSettingRow(page, 'Rest timer')).toContainText('On for 1 of 2');
    await appSettingRow(page, 'Rest timer').click();
    await expect(nate).toHaveAttribute('aria-checked', 'true');
    await expect(sam).toHaveAttribute('aria-checked', 'false');
  });
});

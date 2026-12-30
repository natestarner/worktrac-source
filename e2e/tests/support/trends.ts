import { leaveAccountPages } from './accountPages';
import { expect, type Page } from '@playwright/test';

export async function openTrends(page: Page) {
  await leaveAccountPages(page);
  await page.getByRole('link', { name: 'Trends' }).click();
  await expect(page).toHaveURL(/\/app\/trends$/);
}

// The chart that leads Trends, with its number, its bars and the five tiles under it.
export const activityCard = (page: Page) => page.getByTestId('activity-card');
export const activityTotal = (page: Page) => page.getByTestId('activity-total');

// A tile is named by its number and its label ("3 Workouts"), so the label is matched at the end.
export const activityMetric = (page: Page, label: string) =>
  page.getByRole('group', { name: 'What the chart counts' }).getByRole('button', { name: new RegExp(`${label}$`) });
export const exerciseMetric = (page: Page, label: string) =>
  page.getByRole('group', { name: 'Exercise metric' }).getByRole('button', { name: new RegExp(`${label}$`) });

// Trends, then an exercise's own page from its row in the list.
export async function openExerciseTrends(page: Page, name: string) {
  await openTrends(page);
  await page.locator('.trends-list').getByRole('button', { name: new RegExp(`^${name}`) }).first().click();
  await expect(page).toHaveURL(/\/app\/trends\/exercise\//);
  await expect(page.getByTestId('exercise-figure')).toBeVisible();
}

export const exerciseRecord = (page: Page, label: string) =>
  page.getByTestId('exercise-records').getByRole('button', { name: new RegExp(`^${label}`) });

// A routine's own page: from its row on Trends, or "View progress" on the Routines tab.
export const routinesCard = (page: Page) => page.getByTestId('routines-card');
export const routineCount = (page: Page) => page.getByTestId('routine-count');
export const routineExercises = (page: Page) => page.getByTestId('routine-exercises');

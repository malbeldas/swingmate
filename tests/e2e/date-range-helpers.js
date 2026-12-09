// The one-calendar date field (app/ui/date-range.js): open it from the field inside `scope` and tap
// the two days, moving months when needed. Taps, not typing, so it runs the same at 375 and 1280.
import { expect } from '@playwright/test';

export const calendar = (page) => page.locator('#date-range-picker');

export async function openDates(scope) {
  await scope.locator('.date-range-btn').click();
  const dialog = calendar(scope.page());
  await expect(dialog).toBeVisible();
  return dialog;
}

export async function tapDay(page, iso) {
  const dialog = calendar(page);
  const day = dialog.locator(`.range-day[data-date="${iso}"]`);
  for (let i = 0; i < 24 && !(await day.count()); i++) await dialog.getByRole('button', { name: 'Next month' }).click();
  await day.click();
}

// Picks both ends; the calendar closes by itself after the second tap.
export async function pickDates(scope, start, end) {
  const page = scope.page();
  await openDates(scope);
  await tapDay(page, start);
  await tapDay(page, end);
  await expect(calendar(page)).toBeHidden();
}

// The two hidden inputs behind the field, as { start, end }.
export async function datesOf(scope) {
  const [start, end] = await scope.locator('.date-range input[type=hidden]').evaluateAll((inputs) => inputs.map((i) => i.value));
  return { start, end };
}

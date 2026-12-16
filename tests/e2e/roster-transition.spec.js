// AC-002-1: the travel-night answer can be flipped back and forth without losing the night (QA pass, Dec 2026).
import { test, expect } from '@playwright/test';

test('AC-002-1 travel night returns after reversing the answer', async ({ page }, info) => {
  await page.context().route('**/*', route => new URL(route.request().url()).origin === 'http://localhost:4173'
    ? route.continue() : route.abort());
  await page.clock.setFixedTime(new Date('2026-10-29T10:00:00+08:00'));
  await page.goto('/how-it-works.html');
  const toggle = page.getByLabel('Do you fly home on the last day of your swing?');
  for (const count of [1, 0, 1]) {
    await toggle.setChecked(Boolean(count));
    await expect(page.locator('#strip .night.travel')).toHaveCount(count);
    await expect(page.locator('#nights-summary')).toHaveText((7 + count) + ' nights in town every 21 days');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await info.attach('roster', { body: await page.screenshot(), contentType: 'image/png' });
});

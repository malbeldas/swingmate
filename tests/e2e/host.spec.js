// For hosts (host.html, Maxi 3 Dec 2026): the page the home links to for people with a room. Static:
// it runs without the local Supabase (only the account menu would need it).
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  // Fixed clock: Thursday 29 Oct 2026 in Perth.
  await page.clock.setFixedTime(new Date('2026-10-29T10:00:00+08:00'));
});

test('host page: the room is free every night the host is on site (BR-ROS-003)', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/host.html');
  await expect(page.locator('h1')).toHaveText('Your room sits empty every swing.');
  // 14:7 starting Mon 2 Nov, flying home on the last day and out on the first: 13 of 21 free.
  await expect(page.locator('#host-stat')).toHaveText('13 empty nights every 21 days');
  await expect(page.locator('#host-nights-line')).toHaveText('Your room is empty 13 of every 21 nights while you’re on site.');
  await expect(page.locator('#host-strip [role="listitem"]')).toHaveCount(28);
  // Thu 29 Oct to Sun 1 Nov: the host is still on R&R, so the room is theirs.
  await expect(page.locator('#host-strip [role="listitem"]').first()).toHaveClass(/home/);
  await expect(page.locator('#host-strip [role="listitem"]').nth(4)).toHaveAttribute('aria-label', /room free, you’re on site/);
  await page.getByRole('button', { name: '8:6' }).click();
  await expect(page.locator('#host-stat')).toHaveText('7 empty nights every 14 days');
  // The host's picture of one room and two swings, labelled Example (BR-TRU-006).
  await expect(page.locator('#host-swing .tag')).toHaveText('Example');
  await expect(page.locator('#host-swing .swing-row.room strong')).toHaveText('Your room');
  expect(errors).toEqual([]);
});

test('host page: money only from the price the host types, and it waits for the wizard (BR-TRU-006)', async ({ page }) => {
  await page.goto('/host.html');
  await expect(page.locator('#host-money-line')).toBeHidden();
  await page.getByLabel(/Rent you’d ask per week/).fill('3x00');
  await expect(page.getByLabel(/Rent you’d ask per week/)).toHaveValue('300');
  await expect(page.locator('#host-money-line')).toHaveText('At $300 a week, that’s $15,600 a year towards your rent or mortgage.');
  // Kept for this tab only: the price (a number) and the roster, never in localStorage.
  const stored = await page.evaluate(() => ({ price: sessionStorage.getItem('swingmate.hostPrice'), roster: JSON.parse(sessionStorage.getItem('swingmate.visitorRoster')), local: Object.keys(localStorage) }));
  expect(stored.price).toBe('300');
  expect(stored.roster).toMatchObject({ daysOn: 14, daysOff: 7 });
  expect(stored.local.filter((k) => k.includes('host'))).toEqual([]);
  await page.getByLabel(/Rent you’d ask per week/).fill('');
  await expect(page.locator('#host-money-line')).toBeHidden();
  expect(await page.evaluate(() => sessionStorage.getItem('swingmate.hostPrice'))).toBeNull();
  for (const id of ['#host-cta-top', '#host-cta-calc', '#host-cta-bottom']) await expect(page.locator(id)).toHaveAttribute('href', 'list.html');
});

test('host page: no horizontal scroll and the CSP of SEC-22 is present', async ({ page }) => {
  await page.goto('/host.html');
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("script-src 'self' https://challenges.cloudflare.com;");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

// The home as the product (UC-001, DEC-018): a thin Coming soon banner, the search in the hero and
// the newest homes around Perth. Runs against the local Supabase and supabase/seed.sql (local and
// CI only, BR-TRU-006). Needs `supabase start` and `npm run local:config`, which CI runs first.
import { test, expect } from '@playwright/test';
import { calendar, openDates, pickDates, tapDay } from './date-range-helpers.js';
import { PASSWORD, createMember, requireLocalSupabase, sheet, uniqueEmail } from './auth-helpers.js';

test.beforeAll(requireLocalSupabase);

const BALDIVIS = 50054;

function perthDay(offset = 0) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Perth' }).format(new Date());
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

test('the home shows the Coming soon banner above the header', async ({ page }) => {
  await page.goto('/');
  const banner = page.locator('#soon-banner');
  await expect(banner).toHaveText('Coming soon · Pilot opening in Perth');
  const [bannerBox, headerBox] = [await banner.boundingBox(), await page.locator('.site-header').boundingBox()];
  expect(bannerBox.y + bannerBox.height).toBeLessThanOrEqual(headerBox.y + 1);
  expect(bannerBox.height).toBeLessThan(60);
});

test('AC-001-1 searching from the home opens the results with the place and dates', async ({ page }) => {
  await page.goto('/');
  const form = page.locator('#home-search');
  await expect(form).toBeVisible();
  await form.getByLabel('Where are you looking?').fill('Baldivis, WA');
  await pickDates(form, perthDay(7), perthDay(21));
  await expect(form.locator('.date-range-btn')).toContainText('14 nights');
  await form.getByRole('button', { name: 'Search homes' }).click();
  // The results page adds the radius it chose (search.js) once it loads, so it may or may not be there yet.
  await expect(page).toHaveURL(new RegExp(`search\\.html\\?place=${BALDIVIS}(&radius=\\d+)?&in=${perthDay(7)}&out=${perthDay(21)}`));
  await expect(page.locator('#results-heading')).toHaveText(/near Baldivis, WA/);
});

test('UC-001 E1 E2 the home search asks for a place, and its calendar keeps check-out after check-in', async ({ page }) => {
  await page.goto('/');
  const form = page.locator('#home-search');
  await form.getByRole('button', { name: 'Search homes' }).click();
  await expect(page.locator('#home-place-error')).toBeVisible();
  await expect(page).toHaveURL(/\/(index\.html)?$/);
  await form.getByLabel('Where are you looking?').fill('Baldivis, WA');
  await openDates(form);
  await tapDay(page, perthDay(10));
  await tapDay(page, perthDay(5)); // before the check-in: starts again instead of a wrong range
  await expect(calendar(page).locator('#range-done')).toBeDisabled();
  // Closing with only one day keeps the field as it was: no dates.
  await page.keyboard.press('Escape');
  await expect(calendar(page)).toBeHidden();
  await expect(form.locator('.date-range-btn')).toContainText('Add dates');
  await expect(page).toHaveURL(/\/(index\.html)?$/);
});

test('BR-FIT-006 the home lists published homes around Perth, newest first, linking to each home', async ({ page }) => {
  await page.goto('/');
  const homes = page.locator('#homes');
  await expect(homes).toBeVisible();
  const cards = homes.locator('.home-card');
  await expect(cards.first()).toBeVisible();
  expect(await cards.count()).toBeLessThanOrEqual(6);
  const titles = await cards.locator('h3').allTextContents();
  expect(titles).not.toContain('Seed: draft never shown');
  expect(titles).not.toContain('Seed: room in Karratha');
  await expect(cards.first()).toHaveAttribute('href', /^listing\.html\?id=[0-9a-f-]+&place=51230&radius=50$/);
  await expect(homes.locator('#homes-all')).toHaveAttribute('href', 'search.html?place=51230&radius=50');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('UC-001 step 3 the home search takes an optional roster and the results use it', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  const form = page.locator('#home-search');
  await expect(form.locator('#home-roster-btn')).toBeHidden();
  // The guided form (13 Dec 2026): a roster chip opens the sheet on that pattern.
  await form.getByRole('button', { name: '14:7 roster' }).click();
  const picker = page.locator('#roster-picker');
  await picker.getByRole('button', { name: '14 : 7' }).click();
  await picker.getByRole('button', { name: 'Save roster' }).click();
  await expect(picker).toBeHidden();
  await expect(form.locator('#home-roster-summary')).toHaveText(/^14:7 · next swing \w{3} \d{1,2} \w{3} · Edit$/);
  await expect(form.getByRole('button', { name: '14:7 roster' })).toHaveAttribute('aria-pressed', 'true');

  // No dates: the roster sets the nights (BR-SRC-001), so the results page shows the same roster.
  await form.getByLabel('Where are you looking?').fill('Baldivis, WA');
  await form.getByRole('button', { name: 'Search homes' }).click();
  await expect(page.locator('#results-heading')).toHaveText(/near Baldivis, WA/);
  await expect(page.locator('#roster-summary')).toHaveText(/^14:7 · next swing .* · Edit$/);
  await expect(page.locator('#first-visit')).toBeHidden(); // AC-002-5
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('UC-001 step 3 with a session the home saves the roster to the account and preloads it', async ({ page, request }, testInfo) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const email = uniqueEmail(testInfo, 'home-roster');
  await createMember(request, email);
  await page.goto('/');
  await page.locator('#account').getByRole('button', { name: 'Log in', exact: true }).click();
  await sheet(page).getByLabel('Email').fill(email);
  await sheet(page).getByLabel('Password').fill(PASSWORD);
  await sheet(page).getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(sheet(page)).toBeHidden();

  const form = page.locator('#home-search');
  await form.getByRole('button', { name: '8:6 roster' }).click();
  const picker = page.locator('#roster-picker');
  await expect(picker.getByRole('button', { name: '8 : 6' })).toHaveAttribute('aria-pressed', 'true');
  await picker.getByRole('button', { name: 'Save roster' }).click();
  await expect(picker).toBeHidden();
  await expect(form.locator('#home-roster-summary')).toHaveText(/^8:6 · next swing .* · Edit$/);

  // In the account (P-05), not in the tab: a fresh tab of the same session still has it.
  const other = await page.context().newPage();
  await other.goto('/');
  await expect(other.locator('#home-roster-summary')).toHaveText(/^8:6 · next swing .* · Edit$/);
  await other.goto('/account.html');
  await expect(other.locator('#account-main #roster-summary')).toContainText('8:6 · next swing');
  expect(errors).toEqual([]);
});

test('"Search homes" calls for attention, and stops for people who ask for reduced motion', async ({ page }) => {
  await page.goto('/');
  const cta = page.locator('#home-search').getByRole('button', { name: 'Search homes' });
  // It pulses once it is on screen (13 Dec 2026), not while it waits below the fold.
  await cta.scrollIntoViewIfNeeded();
  await expect(cta).toHaveClass(/cta-on/);
  await expect(cta).toHaveCSS('animation-name', 'cta-ring');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(cta).toHaveCSS('animation-name', 'none');
});

test.describe('home tour', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('DEC-016 the first visit to the home points at the way in for people who need a room and for hosts, once', async ({ page }) => {
    await page.goto('/');
    const tour = page.locator('#home-tour');
    await expect(tour.locator('.tour-title')).toHaveText('Need a room?');
    await expect(tour.locator('.tour-count')).toHaveText('1 of 2');
    // Nothing behind the window takes a click while it is open.
    const door = await page.locator('#host-door').boundingBox();
    await page.mouse.click(door.x + 10, door.y + 10);
    await expect(page).not.toHaveURL(/host\.html/);
    await tour.getByRole('button', { name: 'Next' }).click();
    await expect(tour.locator('.tour-title')).toHaveText('Have a room?');
    // The ring slides over in 0.25 s and then sits on the pill.
    await expect.poll(async () => {
      const [ring, target] = [await page.locator('.tour-ring').boundingBox(), await page.locator('#host-door').boundingBox()];
      return Math.abs(ring.x + 6 - target.x) + Math.abs(ring.y + 6 - target.y);
    }).toBeLessThan(3);
    await tour.getByRole('button', { name: 'Got it' }).click();
    await expect(tour).toHaveCount(0);
    await page.reload();
    await expect(page.locator('#home-search')).toBeVisible();
    await expect(page.locator('#home-cards .home-card').first()).toBeVisible();
    await expect(tour).toHaveCount(0);
    const stored = await page.evaluate(() => localStorage.getItem('swingmate.homeTourDone'));
    expect(stored).toBe('1');
  });
});

test('UC-001 the home hero runs edge to edge, the popular places fill the search and "I have a room" asks the host questions', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  const band = await page.locator('.hero-bleed').boundingBox();
  expect(Math.round(band.width)).toBe(page.viewportSize().width);
  const form = page.locator('#home-search');
  await form.getByRole('button', { name: 'Perth' }).click();
  await expect(form.getByLabel('Where are you looking?')).toHaveValue('Perth, WA');
  await expect(form.getByRole('button', { name: 'Perth' })).toHaveAttribute('aria-pressed', 'true');
  await expect(form.locator('#home-roster-chips .chip')).toHaveText(['14:7', '8:6', '7:7', '14:14', '21:7', 'Other']);
  await form.getByRole('button', { name: 'Search homes' }).click();
  await expect(page).toHaveURL(/search\.html\?place=51230/);
  await page.goto('/');
  const before = await form.boundingBox();
  await form.getByText('I have a room').click();
  await expect(form.getByLabel('Where are you looking?')).toBeHidden();
  // Maxi, 13 Dec 2026: from tablet up the card keeps its height, and the photo slot speaks to hosts.
  if (page.viewportSize().width >= 768) expect(Math.round((await form.boundingBox()).height)).toBe(Math.round(before.height));
  await expect(page.locator('#guide-title')).toHaveText('Share your room');
  await expect(page.locator('#host-visual')).toBeVisible();
  await expect(page.locator('#hero-photo')).toBeHidden();
  await expect(page.locator('#host-door')).toBeHidden();
  await expect(page.locator('#host-visual-tag')).toBeVisible();
  await form.getByLabel('Rent per week (AUD)').fill('320');
  await expect(page.locator('#host-visual-big')).toHaveText('$16,640');
  await expect(page.locator('#host-visual-unit')).toHaveText('a year at $320 a week');
  await expect(page.locator('#host-visual-tag')).toBeHidden();
  // With the host sections on the home, the button goes to the calculator below, same rent.
  await form.getByRole('link', { name: 'See what your empty nights are worth' }).click();
  await expect(page.locator('#host-form [name=price]')).toHaveValue('320');
  expect(errors).toEqual([]);
});

test('UC-001 "I have a room" turns the rest of the home into the host landing, and back', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  const form = page.locator('#home-search');
  await expect(page.locator('#opposite')).toBeVisible();
  await form.getByText('I have a room').click();
  // Maxi, 13 Dec 2026: the same sections as host.html, with the home keeping its one h1.
  await expect(page.locator('#host-view #host-calc')).toBeVisible();
  await expect(page.locator('#host-view h2.host-view-title')).toContainText('Turn your empty swing nights');
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.locator('#opposite')).toBeHidden();
  await expect(page.locator('#faq')).toBeHidden();
  await expect(page.locator('#host-stat')).not.toBeEmpty();
  // The rent typed in the hero goes to the calculator below, without leaving the home.
  await form.getByLabel('Rent per week (AUD)').fill('250');
  await form.getByRole('link', { name: 'See what your empty nights are worth' }).click();
  await expect(page).toHaveURL(/\/(index\.html)?$/);
  await expect(page.locator('#host-form [name=price]')).toHaveValue('250');
  await expect(page.locator('#host-stat')).toContainText('$13,000');
  await form.getByText('Looking for a room').click();
  await expect(page.locator('#host-view')).toBeHidden();
  await expect(page.locator('#opposite')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the header links are bigger and "For hosts" stands out in amber', async ({ page }) => {
  await page.goto('/');
  const hosts = page.locator('#nav-hosts');
  // Under 480 px the header keeps only Log in and Sign up next to the logo (layout.spec.js).
  if (page.viewportSize().width < 480) {
    await expect(page.locator('.site-header .account')).toBeVisible();
    await expect(hosts).toBeHidden();
    return;
  }
  await expect(hosts).toBeVisible();
  expect(await hosts.evaluate((a) => getComputedStyle(a).backgroundColor)).toBe('rgb(230, 138, 75)');
  if (page.viewportSize().width >= 768) {
    expect(await page.locator('.site-nav a').first().evaluate((a) => getComputedStyle(a).fontSize)).toBe('16px');
  }
});

test('every page is as wide as the home, and the hosts\' header has an amber way back to the rooms', async ({ page }) => {
  const wrapWidth = () => page.locator('.site-header .wrap').evaluate((w) => w.getBoundingClientRect().width);
  await page.goto('/');
  const home = await wrapWidth();
  for (const path of ['/how-it-works.html', '/search.html', '/host.html', '/terms.html']) {
    await page.goto(path);
    expect(Math.round(await wrapWidth())).toBe(Math.round(home));
  }
  // Maxi, 14 Dec 2026: "Find a room" on the hosts' page, like "For hosts" on the home.
  await page.goto('/host.html');
  if (page.viewportSize().width >= 480) {
    const back = page.locator('#nav-seekers');
    await expect(back).toHaveText('Find a room');
    expect(await back.evaluate((a) => getComputedStyle(a).backgroundColor)).toBe('rgb(230, 138, 75)');
    await back.click();
    await expect(page).toHaveURL(/\/(index\.html)?$/);
    // On the home, "I have a room" turns the pill into the way back, and it brings the rooms back.
    await page.locator('#home-search').getByText('I have a room').click();
    await expect(page.locator('#host-view #host-calc')).toBeVisible();
    await expect(page.locator('#nav-hosts')).toHaveText('Find a room');
    await page.locator('#nav-hosts').click();
    await expect(page.locator('#home-search [value=seek]')).toBeChecked();
    await expect(page.locator('#opposite')).toBeVisible();
    await expect(page.locator('#nav-hosts')).toHaveText('For hosts');
  }
});

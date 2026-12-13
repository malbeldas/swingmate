// UC-001 against the local Supabase and the example listings in supabase/seed.sql (local and CI
// only, BR-TRU-006). Needs `supabase start` and `npm run local:config`, which CI runs first.
import { test, expect } from '@playwright/test';
import { calendar, openDates, pickDates, tapDay } from './date-range-helpers.js';
import { requireLocalSupabase } from './auth-helpers.js';

test.beforeAll(requireLocalSupabase);

const BALDIVIS = 50054;
const KALGOORLIE = 50712;
const SEED = {
  allFree: 'Seed: room free every night',
  oneTaken: 'Seed: entire place, one night taken',
  half: 'Seed: room free for half the stay',
  most: 'Seed: room free most of the stay',
  mandurah: 'Seed: room in Mandurah',
  karratha: 'Seed: room in Karratha',
  draft: 'Seed: draft never shown',
};

function perthDay(offset = 0) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Perth' }).format(new Date());
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

const cards = (page) => page.locator('.result-card');
const card = (page, title) => cards(page).filter({ has: page.getByRole('heading', { name: title }) });
const titles = (page) => cards(page).locator('h2').allTextContents();
// Filters fold above the list on phones; open them before using them.
async function openFilters(page) {
  const filters = page.locator('#filters');
  if (!(await filters.evaluate((d) => d.open))) await filters.locator('summary').click();
}
// On phones the bar folds into one line once a search shows; open it before using its fields.
async function openBar(page) {
  await expect(page.locator('#results-heading')).toBeVisible();
  const summary = page.locator('#search-summary');
  if (await summary.isVisible()) await summary.click();
  await expect(page.locator('#search-form')).toBeVisible();
}
const stay = `in=${perthDay(7)}&out=${perthDay(21)}`;

test.beforeEach(async ({ page }, testInfo) => {
  // The first-visit strip has its own test; keep it out of the way in the others.
  if (testInfo.title.startsWith('AC-002-5')) return;
  await page.addInitScript(() => { try { localStorage.setItem('swingmate.firstVisitDone', '1'); } catch { /* */ } });
});

test('AC-001-5 only homes inside the radius show, and a wider radius brings more', async ({ page }) => {
  await page.goto(`/search.html?place=${BALDIVIS}`);
  await expect(page.locator('#results-heading')).toHaveText('4 homes near Baldivis, WA');
  const shown = await titles(page);
  expect(shown).toEqual(expect.arrayContaining([SEED.allFree, SEED.oneTaken, SEED.half, SEED.most]));
  expect(shown).not.toContain(SEED.mandurah);
  expect(shown).not.toContain(SEED.karratha);
  expect(shown).not.toContain(SEED.draft);
  await openBar(page);
  await expect(page.getByLabel('Radius')).toHaveValue('15');

  await page.getByLabel('Radius').selectOption('25');
  await expect(page.locator('#results-heading')).toHaveText('5 homes near Baldivis, WA');
  await expect(card(page, SEED.mandurah)).toBeVisible();
  await expect(page).toHaveURL(/radius=25/);
});

test('AC-001-1 AC-001-3 AC-001-4 dates set the nights, Great before Good, Partial only on request, Poor never', async ({ page }) => {
  await page.goto(`/search.html?place=${BALDIVIS}&${stay}`);
  await expect(page.locator('#results-heading')).toHaveText('2 homes fit your dates near Baldivis, WA');
  expect(await titles(page)).toEqual([SEED.allFree, SEED.oneTaken]);
  await expect(card(page, SEED.allFree).locator('.fit-badge')).toHaveText('Great date fit');
  await expect(card(page, SEED.allFree)).toContainText('Free for all 14 nights you need');
  await expect(card(page, SEED.oneTaken).locator('.fit-badge')).toHaveText('Good date fit');
  await expect(card(page, SEED.oneTaken)).toContainText('Free for 13 of 14 nights you need');
  await expect(page.getByText('Sorted by fit first, then price')).toBeVisible();

  await page.getByRole('button', { name: 'Show near matches (1)' }).click();
  expect(await titles(page)).toEqual([SEED.allFree, SEED.oneTaken, SEED.most]);
  await expect(card(page, SEED.most).locator('.fit-badge')).toHaveText('Partial fit');
  expect(await titles(page)).not.toContain(SEED.half);
  await expect(page.locator('#results').getByText("Homes that don't fit are never shown.")).toBeVisible();
});

test('BR-FIT-006 without dates or roster homes show without a fit label', async ({ page }) => {
  await page.goto(`/search.html?place=${BALDIVIS}`);
  await expect(cards(page)).toHaveCount(4);
  await expect(page.locator('.result-card .fit-badge')).toHaveCount(0);
  await expect(cards(page).first()).toContainText('Add your dates or roster to see the fit');
  await openFilters(page);
  await expect(page.getByText('Add dates or your roster to filter by fit.')).toBeVisible();
});

test('AC-001-6 filters that leave nothing show the empty state, and Clear filters brings the homes back', async ({ page }) => {
  await page.goto(`/search.html?place=${BALDIVIS}`);
  await expect(cards(page)).toHaveCount(4);
  await openFilters(page);
  await page.getByLabel('Entire place').check();
  await expect(cards(page)).toHaveCount(1);
  await page.getByLabel('Max price per week').selectOption('300');
  await expect(page.getByRole('heading', { name: 'No homes match these filters' })).toBeVisible();
  await expect(page.getByText('There are homes in Baldivis, WA, but your filters hide them.')).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(cards(page)).toHaveCount(4);
});

test('AC-001-7 a place without homes shows the ways out and never an invented home', async ({ page }) => {
  await page.goto(`/search.html?place=${KALGOORLIE}`);
  await expect(page.getByRole('heading', { name: 'No places in Kalgoorlie, WA yet' })).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Search \d+ km around/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Have a spare room in Kalgoorlie, WA? List it for free' })).toBeVisible();
});

test('UC-001 E1 and E2 an unknown place or bad dates do not search', async ({ page }) => {
  await page.goto('/search.html');
  // Before any search the homes around the pilot city show; a search that doesn't run leaves them.
  const heading = page.locator('#results-heading');
  await expect(heading).toHaveText('Homes around Perth, WA');
  await page.getByLabel('Location').fill('Nowhere at all');
  await page.getByRole('button', { name: 'Search homes' }).click();
  await expect(page.getByText('Choose a suburb or city from the list')).toBeVisible();
  await expect(heading).toHaveText('Homes around Perth, WA');
  expect(new URL(page.url()).search).toBe('');

  await page.getByLabel('Location').fill('Baldivis, WA');
  // UC-001 E2: one calendar for both dates, so check-out can't land before check-in: a day before
  // the check-in starts again, and Done waits for the check-out.
  const form = page.locator('#search-form');
  await openDates(form);
  await expect(calendar(page).locator(`.range-day[data-date="${perthDay(-1)}"]`)).toHaveAttribute('aria-disabled', 'true');
  await tapDay(page, perthDay(10));
  await tapDay(page, perthDay(5));
  await expect(calendar(page)).toBeVisible();
  await expect(calendar(page).locator('#range-hint')).toHaveText('Now tap your check-out day');
  await expect(calendar(page).locator('#range-done')).toBeDisabled();
  await tapDay(page, perthDay(12));
  await expect(calendar(page)).toBeHidden();
  await expect(form.locator('.date-range-btn')).toContainText('7 nights');
  await expect(heading).toHaveText('Homes around Perth, WA');
  expect(new URL(page.url()).search).toBe('');

  await page.getByRole('button', { name: 'Search homes' }).click();
  await expect(page.locator('#results-heading')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`place=${BALDIVIS}&radius=15&in=${perthDay(5)}&out=${perthDay(12)}`));
});

test('UC-001 E2 dates that came in the link wrong mark the field and explain the rule', async ({ page }) => {
  await page.goto(`/search.html?place=${BALDIVIS}&in=${perthDay(10)}&out=${perthDay(5)}`);
  await expect(page.getByText('Check-out is after check-in')).toBeVisible();
  await expect(page.locator('#search-form .date-range-btn')).toHaveAttribute('aria-invalid', 'true');
});

test('UC-001 E3 a server error offers to try again and keeps the search', async ({ page }) => {
  let fail = true;
  await page.route('**/rest/v1/rpc/search_listings', (route) => (fail ? route.fulfill({ status: 500, body: '{}' }) : route.fallback()));
  await page.goto(`/search.html?place=${BALDIVIS}`);
  await expect(page.getByText("We couldn't load homes. Try again.")).toBeVisible();
  await expect(page.getByLabel('Location')).toHaveValue('Baldivis, WA');
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(cards(page)).toHaveCount(4);
});

test('BR-SRC-001 with a roster and no dates the fit is by roster; dates then win', async ({ page }) => {
  await page.goto(`/search.html?place=${BALDIVIS}`);
  await openBar(page);
  await page.getByRole('button', { name: 'Add my roster' }).click();
  await page.locator('#roster-picker').getByRole('button', { name: 'Save roster' }).click();
  await expect(page.locator('#roster-summary')).toHaveText(/^14:7 · next swing .+ · Edit$/);
  await expect(card(page, SEED.allFree).locator('.fit-badge')).toHaveText('Great roster fit');
  await expect(page.locator('.legend').getByText('Your R&R')).toBeVisible();

  await page.goto(`/search.html?place=${BALDIVIS}&${stay}`);
  await expect(card(page, SEED.allFree).locator('.fit-badge')).toHaveText('Great date fit');
  await expect(page.getByText('Your dates are used for this search instead of your roster.')).toBeVisible();
});

test('AC-001-8 the card shows 4 dated weeks and the page never scrolls sideways', async ({ page }) => {
  await page.goto(`/search.html?place=${BALDIVIS}&${stay}`);
  const first = cards(page).first();
  await expect(first.locator('.week')).toHaveCount(4);
  await expect(first.locator('.week-label').first()).toHaveText(/^\d{1,2} \w{3}$/);
  await expect(first.locator('.night')).toHaveCount(28);
  await expect(first.locator('.night').first()).toHaveAttribute('title', /^\d{1,2} \w{3}: (Available|Unavailable)/);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath(`results-${test.info().project.name}.png`), fullPage: true });
});

// The window of the tour sits next to the control it talks about (once the smooth scroll lands).
async function nextTo(page, selector) {
  await expect.poll(async () => {
    const pop = await page.locator('#first-visit').boundingBox();
    const target = await page.locator(selector).first().boundingBox();
    return Math.min(Math.abs(pop.y - (target.y + target.height)), Math.abs(target.y - (pop.y + pop.height)));
  }).toBeLessThanOrEqual(30);
}

test('AC-002-5 the first-visit tour points at each real part of the page, and Skip ends it for good without personal data', async ({ page }) => {
  await page.goto(`/search.html?place=${BALDIVIS}`);
  const tour = page.locator('#first-visit');
  await expect(tour).toBeVisible();
  await expect(tour.locator('.tour-title')).toHaveText('Where do you need a room?');
  await nextTo(page, '#search-form .search-place');
  await tour.getByRole('button', { name: 'Next' }).click();
  await expect(tour.locator('.tour-title')).toHaveText('Add your roster');
  await nextTo(page, '#roster-btn');
  await tour.getByRole('button', { name: 'Next' }).click();
  await expect(tour.locator('.tour-title')).toHaveText('See who fits');
  await nextTo(page, '.result-card .card-weeks');
  await tour.getByRole('button', { name: 'Back' }).click();
  await expect(tour.locator('.tour-title')).toHaveText('Add your roster');
  await nextTo(page, '#roster-btn');
  // While it is open the page stays still: no scrolling and no clicks behind the window.
  // Wait for the tour's own smooth scroll to the step to land before measuring.
  let before = -1;
  await expect.poll(async () => { const y = await page.evaluate(() => scrollY); const same = y === before; before = y; return same; }, { intervals: [200] }).toBe(true);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => scrollY)).toBe(before);
  const link = await cards(page).first().getByRole('link', { name: 'View home' }).boundingBox();
  await page.mouse.click(link.x + link.width / 2, link.y + link.height / 2);
  await expect(page).toHaveURL(/search\.html/);
  await expect(tour).toBeVisible();
  await tour.getByRole('button', { name: 'Skip tour', exact: true }).first().click();
  await expect(tour).toHaveCount(0);
  await expect(page.locator('.tour-ring')).toHaveCount(0);
  await page.reload();
  await expect(cards(page).first()).toBeVisible();
  await expect(tour).toHaveCount(0);
  const stored = await page.evaluate(() => ({ ...localStorage }));
  expect(stored).toEqual({ 'swingmate.firstVisitDone': '1', 'swingmate.homeTourDone': '1' }); // homeTourDone comes from playwright.config
});

test('AC-002-5 finishing the tour on "Message the host" also ends it for good', async ({ page }) => {
  await page.goto(`/search.html?place=${BALDIVIS}`);
  const tour = page.locator('#first-visit');
  for (let i = 0; i < 3; i++) await tour.getByRole('button', { name: 'Next' }).click();
  await expect(tour.locator('.tour-title')).toHaveText('Message the host');
  await expect(tour).toContainText('You only need an account when you send.');
  await nextTo(page, '.result-card .result-actions a.btn-secondary');
  await tour.getByRole('button', { name: 'Start searching' }).click();
  await expect(tour).toHaveCount(0);
  await expect(page.getByLabel('Location')).toBeFocused();
  await page.reload();
  await expect(cards(page).first()).toBeVisible();
  await expect(tour).toHaveCount(0);
});

test('AC-002-5 UC-002 A0 "Add my roster" in the tour opens the roster picker and ends the tour', async ({ page }) => {
  await page.goto(`/search.html?place=${BALDIVIS}`);
  const tour = page.locator('#first-visit');
  await tour.getByRole('button', { name: 'Next' }).click();
  await tour.getByRole('button', { name: 'Add my roster' }).click();
  await expect(tour).toHaveCount(0);
  await expect(page.locator('#roster-picker')).toBeVisible();
  await page.locator('#roster-picker').getByRole('button', { name: 'Save roster' }).click();
  await page.reload();
  await expect(cards(page).first()).toBeVisible();
  await expect(tour).toHaveCount(0);
});

test('BR-FIT-006 BR-ANL-001 without a place the page shows the homes around the pilot city, without a fit and without counting a search', async ({ page }) => {
  const events = [];
  page.on('request', (req) => {
    if (req.method() === 'POST' && req.url().includes('/rest/v1/analytics_events')) events.push(...[].concat(req.postDataJSON()).map((e) => e.name));
  });
  // A visitor roster from How it works doesn't hide homes from this list.
  await page.goto('/how-it-works.html');
  await page.locator('#roster-chips').getByRole('button', { name: '8:6' }).click();
  await page.goto('/search.html');
  await expect(page.locator('#results-heading')).toHaveText('Homes around Perth, WA');
  await expect(card(page, SEED.allFree)).toBeVisible();
  await expect(cards(page).locator('.fit-badge')).toHaveCount(0);
  await expect(page.getByLabel('Location')).toHaveValue('');
  expect(new URL(page.url()).search).toBe('');
  expect(events).not.toContain('search_performed');
  // A real search takes over from there, and is counted.
  await page.getByLabel('Location').fill('Baldivis, WA');
  await page.getByRole('button', { name: 'Search homes' }).click();
  await expect(page.locator('#results-heading')).not.toHaveText('Homes around Perth, WA');
  expect(new URL(page.url()).searchParams.get('place')).toBe(String(BALDIVIS));
  await expect.poll(() => events).toContain('search_performed');
});

test('AC-003-1 searching never brings the exact address, the host email or phone to the browser', async ({ page }) => {
  const bodies = [];
  page.on('response', async (res) => {
    if (res.url().includes('/rest/v1/')) bodies.push(await res.text().catch(() => ''));
  });
  await page.goto(`/search.html?place=${BALDIVIS}&${stay}`);
  await expect(card(page, SEED.allFree)).toBeVisible();
  await expect.poll(() => bodies.length).toBeGreaterThan(0);
  for (const body of bodies) {
    expect(body).not.toContain('Private St');
    expect(body).not.toContain('address_line');
    expect(body).not.toContain('seed-host@example.test');
    expect(body).not.toContain('61400000999');
  }
  expect(await page.content()).not.toContain('Private St');
});

test('"Search homes" calls for attention while the bar has changes not searched yet', async ({ page }) => {
  await page.goto(`/search.html?place=${BALDIVIS}`);
  await expect(cards(page).first()).toBeVisible();
  const submit = page.locator('#search-submit');
  await expect(submit).not.toHaveClass(/btn-cta/);
  await openBar(page);
  await pickDates(page.locator('#search-form'), perthDay(7), perthDay(21));
  await expect(submit).toHaveClass(/btn-cta/);
  await expect(submit).toHaveCSS('animation-name', 'cta-ring');
  await submit.click();
  await expect(submit).not.toHaveClass(/btn-cta/);
});

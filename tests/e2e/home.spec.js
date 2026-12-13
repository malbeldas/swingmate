import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  // Fixed clock: Thursday 29 Oct 2026 in Perth.
  await page.clock.setFixedTime(new Date('2026-10-29T10:00:00+08:00'));
});

test('BR-ROS-003 a 14:7 with defaults shows 8 nights every 21 days', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/how-it-works.html');
  await expect(page.locator('#nights-summary')).toHaveText('8 nights in town every 21 days');
  await expect(page.locator('#anchor')).toHaveValue('2026-11-02');
  await expect(page.locator('#next-stay')).toHaveText('Next in town: Thu 29 Oct → Mon 2 Nov');
  await expect(page.locator('#strip [role="listitem"]')).toHaveCount(28);
  expect(errors).toEqual([]);
});

test('AC-002-1 the travel night is marked and disappears when not flying home that day', async ({ page }) => {
  await page.goto('/how-it-works.html');
  await expect(page.locator('#strip .night.travel')).toHaveCount(1);
  await expect(page.locator('#strip .night.travel')).toHaveAttribute('aria-label', 'Sun 15 Nov: flying home, sleeping in town');
  await page.getByLabel('Do you fly home on the last day of your swing?').uncheck();
  await expect(page.locator('#strip .night.travel')).toHaveCount(0);
  await expect(page.locator('#nights-summary')).toHaveText('7 nights in town every 21 days');
});

test('no horizontal scroll and the CSP of SEC-22 is present', async ({ page }) => {
  await page.goto('/');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("script-src 'self' https://challenges.cloudflare.com");
});

test('how it works: the example home shows the fit for the roster the visitor picks', async ({ page }) => {
  await page.goto('/how-it-works.html');
  const example = page.locator('.example');
  await expect(example.locator('.tag')).toHaveText('Example');
  await expect(page.locator('#example-fit')).toHaveText('Great roster fit');
  await expect(page.locator('#example-line')).toHaveText(/^Free for all \d+ nights you need in the next 12 weeks$/);
  await expect(page.locator('#example-strip [role="listitem"]')).toHaveCount(28);
  // The free nights are exactly the nights the visitor sleeps in town in the strip above.
  const inTown = await page.locator('#strip .night.home, #strip .night.travel').count();
  await expect(page.locator('#example-strip .night.free')).toHaveCount(inTown);
  await page.getByLabel('Do you fly home on the last day of your swing?').uncheck();
  await expect(page.locator('#example-strip .night.free')).toHaveCount(await page.locator('#strip .night.home').count());
});

test('coming soon: indexable, with share tags and a way to follow the launch', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://swingmate.au/');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://swingmate.au/assets/og-image.png');
  await expect(page.locator('#cta-instagram')).toHaveAttribute('href', 'https://www.instagram.com/swingmate.au/');
  await expect(page.locator('#faq details')).toHaveCount(5);
  const og = await page.request.get('/assets/og-image.png');
  expect(og.ok()).toBe(true);
  const robots = await page.request.get('/robots.txt');
  expect(await robots.text()).toContain('Sitemap: https://swingmate.au/sitemap.xml');
});

test('UC-001 how it works explains sharing with two opposite swings and the room between them', async ({ page }, testInfo) => {
  await page.goto('/how-it-works.html');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Different swings. Same home.');
  const rows = page.locator('#swing-rows .swing-row');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0).locator('.swing-cell')).toHaveCount(28);
  // The room is the visitor's exactly on the nights the host is on site.
  const hostAway = await rows.nth(0).locator('.swing-cell.away').count();
  await expect(rows.nth(2).locator('.swing-cell.yours')).toHaveCount(hostAway);
  await expect(rows.nth(1).locator('.swing-cell.home')).toHaveCount(hostAway);
  await expect(rows.nth(0).locator('.swing-cell').first()).toHaveText('29');
  await page.screenshot({ path: testInfo.outputPath(`how-it-works-${testInfo.project.name}.png`), fullPage: true });
});

test('the home is a landing: search first, the opposite swing in one picture, homes, trust and questions; the full explainers live in How it works', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#roster-form, #swing-demo, .example')).toHaveCount(0);
  // V3 → V4: the opposite swing in one small picture, labelled Example, and the statement.
  await expect(page.locator('#home-swing .swing-row')).toHaveCount(3);
  await expect(page.locator('#home-swing .swing-row.room .swing-cell')).toHaveCount(14);
  await expect(page.locator('#home-swing .tag')).toHaveText('Example');
  await expect(page.locator('#statement')).toContainText('No bookings.');
  await expect(page.locator('#hosts h2')).toHaveText('Your room sits empty every swing.');
  await expect(page.locator('#safety h2')).toHaveText('Built for trust');
  await expect(page.locator('#safety .trust-item')).toHaveCount(4);
  await expect(page.locator('#cta-try')).toHaveAttribute('href', 'how-it-works.html#your-nights');
  // The way in for people with a room: the hero, the menu and the amber band all lead to host.html.
  await expect(page.locator('#host-door')).toHaveAttribute('href', 'host.html');
  await expect(page.locator('#host-door')).toContainText('Have a room?');
  await expect(page.locator('#nav-hosts')).toHaveAttribute('href', 'host.html');
  await expect(page.locator('#cta-host-page')).toHaveAttribute('href', 'host.html#host-nights');
  await expect(page.locator('#cta-list')).toHaveAttribute('href', 'list.html');
  // Instagram links carry the Instagram mark.
  for (const id of ['#cta-instagram', '#cta-host', '#footer-instagram']) await expect(page.locator(`${id} svg`)).toHaveCount(1);
});

test('DEC-016 How it works walks through both sides, step by step', async ({ page }) => {
  await page.goto('/how-it-works.html');
  const walk = page.locator('#walk-seek');
  await expect(walk.locator('.walk-steps li')).toHaveText(['Add your roster', 'See who fits', 'Message the host']);
  // Every step tab is the same size, whatever the length of its title.
  const boxes = await walk.locator('.walk-tab').evaluateAll((tabs) => tabs.map((t) => [Math.round(t.getBoundingClientRect().width), Math.round(t.getBoundingClientRect().height)]));
  expect(new Set(boxes.map((b) => b.join('x'))).size).toBe(1);
  await walk.getByRole('button', { name: 'Next' }).click();
  await expect(walk.locator('.walk-title')).toHaveText('See who fits');
  await page.getByRole('button', { name: 'I have a room to share' }).click();
  const host = page.locator('#walk-host');
  await expect(host.locator('.walk-steps li')).toHaveText(['List your room', 'Verify and publish', 'Hear from people who fit']);
  await host.getByRole('button', { name: 'Hear from people who fit' }).click();
  await expect(host.locator('.walk-title')).toHaveText('Hear from people who fit');
  await expect(host.getByRole('button', { name: 'Back' })).toBeVisible();
});

test('how it works: a roster chip sets the roster, and the calendar lines up under Monday to Sunday', async ({ page }) => {
  await page.goto('/how-it-works.html'); // Thursday 29 Oct 2026
  await page.locator('#roster-chips').getByRole('button', { name: '7:7' }).click();
  await expect(page.locator('#roster-chips').getByRole('button', { name: '7:7' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#nights-summary')).toHaveText(/ nights in town every 14 days$/);
  // Monday to Wednesday before today are blank, so the 29th sits under Thursday.
  await expect(page.locator('#strip .night.blank')).toHaveCount(3);
  await expect(page.locator('#strip [role="listitem"]')).toHaveCount(28);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('UC-001 design demo: moving your swing off the opposite one costs nights and the fit says so, with no percentage (BR-FIT-001, BR-FIT-002)', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/demoDesign.html');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  const demo = page.locator('#swing-demo');
  const result = demo.locator('.play-result');
  await expect(demo.locator('.swing-row')).toHaveCount(3);
  await expect(demo.locator('.swing-row.room .swing-cell')).toHaveCount(28);
  await expect(result).toContainText('Great roster fit');
  await expect(demo.locator('.swing-row.room .swing-cell.clash')).toHaveCount(0);
  await demo.getByRole('button', { name: 'A day later' }).click();
  await demo.getByRole('button', { name: 'A day later' }).click();
  await expect(demo.locator('label')).toHaveText('Your swing 2 days later');
  await expect(result).toContainText('Partial fit');
  await expect(result).toContainText('10 of the 14 nights');
  await expect(result).not.toContainText('%');
  await expect(demo.locator('.swing-row.room .swing-cell.clash')).toHaveCount(4);
  // Another roster starts again from its perfect opposite.
  await demo.getByRole('button', { name: '14:7' }).click();
  await expect(demo.getByRole('button', { name: '14:7' })).toHaveAttribute('aria-pressed', 'true');
  await expect(result).toContainText('Great roster fit');
  // The home-sized version: two weeks and the slider only.
  const small = page.locator('#home-swing');
  await expect(small.locator('.swing-row.room .swing-cell')).toHaveCount(14);
  await expect(small.locator('.roster-chips')).toHaveCount(0);
  await small.getByRole('slider').fill('-3');
  await expect(small.locator('.play-result')).toContainText('Not a fit');
  expect(errors).toEqual([]);
});

test('the design demo stays apart: no screen links to it and the sitemap leaves it out', async ({ page }) => {
  for (const url of ['/', '/how-it-works.html', '/host.html']) {
    await page.goto(url);
    await expect(page.locator('a[href*="demoDesign"]')).toHaveCount(0);
  }
  const sitemap = await page.request.get('/sitemap.xml');
  expect(await sitemap.text()).not.toContain('demoDesign');
});

// Mobile proposals of the full validation (11 Dec 2026), drawn at the device's real size: the search
// button and the first home must fall inside the first screen, and the folded search opens to edit.
test('design demo: the mobile proposals fit the search and the first home in the first screen, and the summary opens to edit', async ({ page }) => {
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/demoDesign.html');
  const inFirstScreen = (id) => page.evaluate((target) => {
    const node = document.getElementById(target);
    const device = node.closest('.dv-device');
    return node.getBoundingClientRect().bottom - device.getBoundingClientRect().top <= Number(device.dataset.height);
  }, id);
  for (const id of ['dv-home-go', 'dv-first-result', 'dv-tablet-go']) expect(await inFirstScreen(id), id).toBe(true);
  // BR-TRU-006: every made-up home says Example.
  await expect(page.locator('#dv-results .tag')).toHaveText(['Example']);
  const summary = page.locator('#dv-results details.dv-summary');
  await expect(summary.locator('.dv-summary-form')).toBeHidden();
  await summary.locator('summary').click();
  await expect(summary.locator('.dv-summary-form')).toBeVisible();
  await expect(summary.locator('input')).toHaveValue('Baldivis, WA');
  expect(errors).toEqual([]);
});

// Full-width hero with a guided form (Maxi, 13 Dec 2026): the band runs edge to edge, the form asks
// one plain question at a time and switches to the host questions. BR-ROS-002 rosters as chips.
test('design demo: the full-width hero fills the screen edge to edge and its guided form answers each tap', async ({ page }, testInfo) => {
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/demoDesign.html');
  const band = await page.locator('#dv-bleed').boundingBox();
  const viewport = page.viewportSize();
  expect(Math.round(band.width)).toBe(viewport.width);
  if (testInfo.project.name === 'desktop') {
    // The band reaches the bottom of the first screen and the whole form fits in it.
    expect(band.y + band.height).toBeGreaterThanOrEqual(viewport.height - 1);
    const go = await page.getByRole('button', { name: 'Show homes that fit' }).boundingBox();
    expect(go.y + go.height).toBeLessThanOrEqual(viewport.height);
  }
  const guide = page.locator('#dv-guide');
  await guide.getByRole('button', { name: 'Show homes that fit' }).click();
  await expect(page.locator('#dv-guide-status')).toHaveText('Tell us where you’re looking first.');
  await guide.getByRole('button', { name: 'Karratha' }).click();
  await expect(page.locator('#dv-place')).toHaveValue('Karratha, WA');
  await expect(guide.getByRole('button', { name: 'Karratha' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#dv-roster .dv-chip')).toHaveText(['14:7', '8:6', '7:7', '14:14', '21:7', 'Other']);
  await guide.getByRole('button', { name: '8:6' }).click();
  await expect(page.locator('#dv-roster-note')).toHaveText('8:6: next you pick the day your swing starts.');
  await guide.getByText('I have a room').click();
  await expect(page.locator('#dv-seek')).toBeHidden();
  await expect(guide.getByLabel('Rent per week (AUD)')).toBeVisible();
  await expect(guide.getByRole('link', { name: 'See what your empty nights are worth' })).toHaveAttribute('href', 'host.html');
  expect(errors).toEqual([]);
});

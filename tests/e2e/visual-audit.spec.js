// Visual audit of the whole product (CLAUDE.md §4.4, skill revision-visual): every screen at 375 and
// 1280, logged out, as a seeker with a conversation, as a host editing a live home and as an admin,
// with the sheets open. Against the local Supabase and supabase/seed.sql (CI). It saves full-page
// screenshots to test-results (the "capturas" artifact of each run), so every PR shows the whole site,
// not only the screens it touched. The frame checks (footer, header, sideways scroll) run on each one.
import { test, expect } from '@playwright/test';
import { SEED_ADMIN, SEED_HOST, createMember, requireLocalSupabase, sheet, startConversation, uniqueEmail } from './auth-helpers.js';

test.beforeAll(requireLocalSupabase);

const TILE = new URL('./fixtures/tile.png', import.meta.url).pathname;
const ALWAYS_FREE = '00000000-0000-0000-0000-00000000f001'; // Baldivis, Seed Host
const BALDIVIS = 50054;

function perthDay(offset = 0) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Perth' }).format(new Date());
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.fulfill({ path: TILE, contentType: 'image/png' }));
});

async function shot(page, testInfo, name) {
  await page.waitForLoadState('networkidle');
  // Sections that fade in on scroll (motion.js) show at once for the screenshot.
  await page.evaluate(() => document.querySelectorAll('.reveal').forEach((n) => n.classList.add('in')));
  const f = await page.evaluate(() => {
    const doc = document.documentElement;
    const footer = document.querySelector('.site-footer')?.getBoundingClientRect();
    const header = document.querySelector('.site-header')?.getBoundingClientRect();
    return {
      overflow: doc.scrollWidth - doc.clientWidth,
      header: header?.height ?? 0,
      footerBottom: footer ? footer.bottom + scrollY : null,
      pageHeight: Math.max(doc.scrollHeight, innerHeight),
    };
  });
  await page.screenshot({ path: testInfo.outputPath(`${testInfo.project.name}-${name}.png`), fullPage: true });
  expect.soft(f.overflow, `${name}: sideways scroll`).toBeLessThanOrEqual(0);
  expect.soft(f.header, `${name}: header on one line`).toBeLessThanOrEqual(80);
  if (f.footerBottom != null) expect.soft(Math.abs(f.footerBottom - f.pageHeight), `${name}: footer at the bottom`).toBeLessThanOrEqual(1);
}

async function logIn(page, email, password) {
  await page.goto('/');
  await page.locator('#account').getByRole('button', { name: 'Log in', exact: true }).click();
  await sheet(page).getByLabel('Email').fill(email);
  await sheet(page).getByLabel('Password').fill(password);
  await sheet(page).getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(sheet(page)).toBeHidden();
}

test('visual audit: logged out', async ({ page }, testInfo) => {
  await page.goto('/');
  await shot(page, testInfo, 'out-home');
  await page.locator('#home-search').getByRole('button', { name: '14:7 roster' }).click();
  await shot(page, testInfo, 'out-home-roster-sheet');
  await page.keyboard.press('Escape');

  await page.goto('/search.html');
  await shot(page, testInfo, 'out-search-start');
  await page.goto(`/search.html?place=${BALDIVIS}&radius=15&in=${perthDay(7)}&out=${perthDay(21)}`);
  await shot(page, testInfo, 'out-search-results');

  await page.goto(`/listing.html?id=${ALWAYS_FREE}&place=${BALDIVIS}&radius=15&in=${perthDay(7)}&out=${perthDay(21)}`);
  await shot(page, testInfo, 'out-detail');
  await page.goto('/listing.html');
  await shot(page, testInfo, 'out-detail-missing');

  await page.goto('/find.html');
  await shot(page, testInfo, 'out-find-1');

  await page.goto('/');
  await page.locator('#account').getByRole('button', { name: 'Sign up' }).click();
  await shot(page, testInfo, 'out-signup-sheet');

  for (const path of ['messages', 'list', 'account', 'admin', 'how-it-works', 'safety', 'terms', 'privacy', 'email-action']) {
    await page.goto(`/${path}.html`);
    await shot(page, testInfo, `out-${path}`);
  }
});

test('visual audit: a seeker with a conversation', async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, 'vera');
  const session = await createMember(request, email, 'Vera');
  await startConversation(request, session, ALWAYS_FREE, 'Hi, I work 8 on 6 off out of Perth. Is the room free for my R&R?', perthDay(7), perthDay(14));
  await logIn(page, email, 'pilot-perth-2026');
  await shot(page, testInfo, 'seeker-home');
  const menu = page.locator('#account .account-toggle');
  if (await menu.isVisible()) await menu.click(); else await page.locator('#account .account-hello').click();
  await shot(page, testInfo, 'seeker-menu-open');

  await page.goto('/account.html');
  await shot(page, testInfo, 'seeker-account');
  await page.goto('/messages.html');
  await shot(page, testInfo, 'seeker-messages');
  await page.locator('.conversation-link').first().click();
  await expect(page.locator('#thread')).toBeVisible();
  await shot(page, testInfo, 'seeker-conversation');
  await page.goto(`/search.html?place=${BALDIVIS}&radius=15`);
  await shot(page, testInfo, 'seeker-search');
  await page.goto('/list.html');
  await shot(page, testInfo, 'seeker-list-step-1');
});

test('visual audit: the host edits a live home', async ({ page }, testInfo) => {
  await logIn(page, SEED_HOST.email, SEED_HOST.password);
  await page.goto('/account.html');
  await shot(page, testInfo, 'host-account');
  await page.goto('/messages.html');
  await shot(page, testInfo, 'host-messages');
  await page.goto(`/list.html?id=${ALWAYS_FREE}`);
  await expect(page.locator('#step-label')).toContainText('Step');
  await shot(page, testInfo, 'host-edit-review');
  for (const name of ['Place', 'Price', 'Photos', 'Nights']) {
    await page.locator('.wizard-progress').getByRole('button', { name }).click();
    await expect(page.locator('.wizard-progress').getByRole('button', { name })).toHaveAttribute('aria-current', 'step');
    await shot(page, testInfo, `host-edit-${name.toLowerCase()}`);
  }
  await page.goto(`/listing.html?id=${ALWAYS_FREE}`);
  await shot(page, testInfo, 'host-own-detail');
});

test('visual audit: the admin', async ({ page }, testInfo) => {
  await logIn(page, SEED_ADMIN.email, SEED_ADMIN.password);
  await page.goto('/admin.html');
  await shot(page, testInfo, 'admin-reports');
  for (const tab of ['find', 'metrics', 'billing']) {
    await page.locator(`#tab-${tab}`).click();
    await shot(page, testInfo, `admin-${tab}`);
  }
});

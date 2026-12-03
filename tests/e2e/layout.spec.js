// The frame of every page, at 375 and 1280 (engineering-constitution.md §6, mobile first): the footer
// sits at the bottom even when the page is short, the header stays on one line, nothing scrolls
// sideways, and a slow load shows a centred loading state, not a line of text in a corner.
// Against the local Supabase (CI); a guard so these details don't slip back in.
import { test, expect } from '@playwright/test';
import { SEED_ADMIN, requireLocalSupabase, sheet } from './auth-helpers.js';

test.beforeAll(requireLocalSupabase);

const PAGES = ['/', '/search.html', '/listing.html', '/messages.html', '/list.html', '/account.html', '/admin.html',
  '/find.html', '/how-it-works.html', '/host.html', '/safety.html', '/terms.html', '/privacy.html', '/email-action.html'];

async function frame(page) {
  return page.evaluate(() => {
    const footer = document.querySelector('.site-footer').getBoundingClientRect();
    const header = document.querySelector('.site-header').getBoundingClientRect();
    const doc = document.documentElement;
    return {
      footerBottom: footer.bottom + scrollY,
      pageHeight: Math.max(doc.scrollHeight, innerHeight),
      viewport: innerHeight,
      headerHeight: header.height,
      overflow: doc.scrollWidth - doc.clientWidth,
    };
  });
}

for (const path of PAGES) {
  test(`layout ${path}: footer at the bottom, one-line header, no sideways scroll`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const f = await frame(page);
    expect(f.overflow).toBeLessThanOrEqual(0);
    expect(f.headerHeight).toBeLessThanOrEqual(80);
    // The footer ends the page: at the bottom of the screen when the content is short.
    expect(Math.abs(f.footerBottom - f.pageHeight)).toBeLessThanOrEqual(1);
    expect(f.footerBottom).toBeGreaterThanOrEqual(f.viewport - 1);
  });
}

test('layout a slow search shows result skeletons, not a line of text, and keeps the footer down', async ({ page }) => {
  await page.route('**/rest/v1/rpc/search_listings**', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
  await page.goto('/search.html?place=50054');
  const skeleton = page.locator('#results .skeleton-list');
  await expect(skeleton).toBeVisible();
  const box = await skeleton.boundingBox();
  const results = await page.locator('#results').boundingBox();
  // It takes the width of the list, where the homes will appear.
  expect(Math.abs(box.width - results.width)).toBeLessThanOrEqual(1);
  const f = await frame(page);
  expect(f.footerBottom).toBeGreaterThanOrEqual(f.viewport - 1);
  await expect(page.locator('#results-heading')).toBeVisible();
  await expect(skeleton).toHaveCount(0);
});

// Small phones (320 px, the narrowest we support): the logo never runs into "Log in", and nothing
// scrolls sideways (revisión responsive, 3 Dec 2026).
test.describe('layout at 320 px', () => {
  test.use({ viewport: { width: 320, height: 640 } });
  for (const path of ['/', '/search.html', '/listing.html', '/list.html', '/account.html', '/host.html', '/how-it-works.html', '/find.html']) {
    test(`layout ${path} at 320: the header keeps a gap between the logo and the account buttons`, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const gap = await page.evaluate(() => {
        const brand = document.querySelector('.site-header .brand').getBoundingClientRect();
        const account = document.querySelector('.site-header #account');
        if (!account || account.hidden) return 99;
        return account.getBoundingClientRect().left - brand.right;
      });
      expect(gap).toBeGreaterThanOrEqual(4);
      const f = await frame(page);
      expect(f.overflow).toBeLessThanOrEqual(0);
      expect(f.headerHeight).toBeLessThanOrEqual(80);
    });
  }
});

test('layout a slow account load shows a centred loading state, not a blank page', async ({ page }) => {
  await page.goto('/account.html');
  await page.locator('#account-main').getByRole('button', { name: 'Log in', exact: true }).click();
  await sheet(page).getByLabel('Email').fill(SEED_ADMIN.email);
  await sheet(page).getByLabel('Password').fill(SEED_ADMIN.password);
  await sheet(page).getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.locator('#account-main').getByRole('heading', { name: 'Profile' })).toBeVisible();
  await page.route('**/rest/v1/profiles**', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
  await page.reload();
  const loading = page.locator('#account-main .loading');
  await expect(loading).toBeVisible();
  const box = await loading.boundingBox();
  const main = await page.locator('#account-main').boundingBox();
  expect(Math.abs(box.width - main.width)).toBeLessThanOrEqual(1);
  await expect(page.locator('#account-main').getByRole('heading', { name: 'Profile' })).toBeVisible();
});

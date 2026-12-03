// The frame of every page, at 375 and 1280 (engineering-constitution.md §6, mobile first): the footer
// sits at the bottom even when the page is short, the header stays on one line, nothing scrolls
// sideways, and a slow load shows a centred loading state, not a line of text in a corner.
// Against the local Supabase (CI); a guard so these details don't slip back in.
import { test, expect } from '@playwright/test';
import { requireLocalSupabase } from './auth-helpers.js';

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

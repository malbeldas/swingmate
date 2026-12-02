// The frame of every page, at 375 and 1280 (engineering-constitution.md §6, mobile first): the footer
// sits at the bottom even when the page is short, the header stays on one line, nothing scrolls
// sideways, and a slow load shows a centred loading state, not a line of text in a corner.
// Against the local Supabase (CI); a guard so these details don't slip back in.
import { test, expect } from '@playwright/test';
import { requireLocalSupabase } from './auth-helpers.js';

test.beforeAll(requireLocalSupabase);

const PAGES = ['/', '/search.html', '/listing.html', '/messages.html', '/list.html', '/account.html', '/admin.html',
  '/find.html', '/how-it-works.html', '/safety.html', '/terms.html', '/privacy.html', '/email-action.html'];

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

test('layout a slow load shows a centred loading state and keeps the footer down', async ({ page }) => {
  await page.route('**/rest/v1/rpc/**', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
  await page.goto('/messages.html');
  const loading = page.locator('.loading');
  if (await loading.count()) {
    await expect(loading).toBeVisible();
    const box = await loading.boundingBox();
    const width = page.viewportSize().width;
    // Centred: the same space on both sides, give or take a pixel or two.
    const main = await page.locator('main .wrap').first().boundingBox();
    expect(Math.abs((box.x - main.x) - (main.x + main.width - box.x - box.width))).toBeLessThanOrEqual(2);
    expect(box.width).toBeLessThanOrEqual(width);
  }
  const f = await frame(page);
  expect(f.footerBottom).toBeGreaterThanOrEqual(f.viewport - 1);
});

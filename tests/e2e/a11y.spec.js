// Accessibility check of the public screens (engineering-constitution.md §6) with axe-core, at 375
// and 1280: WCAG 2.0/2.1 A and AA rules plus axe best practices (landmarks, heading order, one h1). Found in the
// full-site validation of 10 Dec 2026: small amber text under 4.5:1, an unnamed calendar column,
// a gallery you can't reach by keyboard, a page with no h1 and headings that skipped a level.
// The amber "Mate" of the wordmark is the logo (regla hard 8), and logos have no contrast minimum
// (WCAG 1.4.3), so it is left out. The Leaflet map (#area-map) is a third-party widget whose
// focusable container holds its own zoom buttons; it is left out too.
import { createRequire } from 'node:module';
import { test, expect } from '@playwright/test';
import { requireLocalSupabase } from './auth-helpers.js';

const require = createRequire(import.meta.url);
const AXE = require.resolve('axe-core/axe.min.js');
const TILE = new URL('./fixtures/tile.png', import.meta.url).pathname;
const ONE_TAKEN = '00000000-0000-0000-0000-00000000f002';

// axe is injected as a script, which the page's own CSP (script-src 'self') would refuse.
// Reduced motion so axe measures colours at rest, not halfway through a fade or a stagger.
test.use({ bypassCSP: true, reducedMotion: 'reduce' });
test.beforeAll(requireLocalSupabase);
test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.fulfill({ path: TILE, contentType: 'image/png' }));
});

async function violations(page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.querySelectorAll('.reveal').forEach((n) => n.classList.add('in')));
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => (a.effect?.getTiming().iterations === Infinity ? null : a.finished.catch(() => null)))));
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    const result = await window.axe.run({ exclude: [['.wordmark .mate'], ['#area-map']] }, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
    });
    return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  });
}

const PAGES = [
  ['home', '/index.html'],
  ['how it works', '/how-it-works.html'],
  ['for hosts', '/host.html'],
  ['search', '/search.html?place=50054'],
  ['detail', `/listing.html?id=${ONE_TAKEN}`],
  ['safety', '/safety.html'],
  ['email link', '/email-action.html'],
  ['not found', '/404.html'],
  ['design demo', '/demoDesign.html'],
];

for (const [name, path] of PAGES) {
  test(`accessibility: ${name} has no axe violations (WCAG A/AA, landmarks, headings)`, async ({ page }) => {
    await page.goto(path);
    expect(await violations(page)).toEqual([]);
  });
}

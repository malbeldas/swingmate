// E2E: Chromium at 375×740 touch and at 1280×800 (engineering-constitution.md §7, CLAUDE.md §4.4).
import { defineConfig } from '@playwright/test';

const PORT = 4173;
const MOBILE = { viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const DESKTOP = { viewport: { width: 1280, height: 800 } };

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    browserName: 'chromium',
    locale: 'en-AU',
    timezoneId: 'Australia/Perth',
    trace: 'retain-on-failure',
    // The home's first-visit tour covers the page; its own test opens it in a clean context.
    storageState: { cookies: [], origins: [{ origin: `http://localhost:${PORT}`, localStorage: [{ name: 'swingmate.homeTourDone', value: '1' }] }] },
  },
  // Billing (UC-042) is one switch for the whole base, so its tests run alone after everything else
  // and turn it off again; the rest never see it on.
  projects: [
    { name: 'mobile', testIgnore: /billing\.spec\.js/, use: MOBILE },
    { name: 'desktop', testIgnore: /billing\.spec\.js/, use: DESKTOP },
    { name: 'billing-mobile', testMatch: /billing\.spec\.js/, dependencies: ['mobile', 'desktop'], use: MOBILE },
    { name: 'billing-desktop', testMatch: /billing\.spec\.js/, dependencies: ['billing-mobile'], use: DESKTOP },
  ],
  webServer: {
    command: `node tests/e2e/server.js ${PORT}`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
  },
});

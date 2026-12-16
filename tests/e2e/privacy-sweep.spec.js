// BR-TRU-003, regla hard 3: exact address, email, phone and employer never leave the base towards
// another person. A sweep over every page where two people see each other, reading every
// document, fetch and XHR answer and every Realtime frame, not only /rest/v1/ (QA-01, Dec 2026).
// Against the local Supabase and the example host in supabase/seed.sql (local and CI only).
import { test, expect } from '@playwright/test';
import { PASSWORD, SEED_HOST, createMember, local, requireLocalSupabase, sheet, startConversation, uniqueEmail } from './auth-helpers.js';

test.beforeAll(requireLocalSupabase);

const BALDIVIS = 50054;
const ALWAYS_FREE = '00000000-0000-0000-0000-00000000f001';
const ONE_TAKEN = '00000000-0000-0000-0000-00000000f002';
const TILE = new URL('./fixtures/tile.png', import.meta.url).pathname;
const HOST_SECRETS = ['Private St', 'address_line', SEED_HOST.email, '61400000999'];

function perthDay(offset = 0) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Perth' }).format(new Date());
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

// Everything the page receives: answers (read in full before checking) and Realtime frames.
function record(page) {
  const responses = [];
  const frames = [];
  page.on('response', (res) => {
    const req = res.request();
    if (['document', 'xhr', 'fetch'].includes(req.resourceType()) && req.method() !== 'OPTIONS'
      && res.status() !== 204 && !(res.status() >= 300 && res.status() < 400)) responses.push(res);
  });
  page.on('websocket', (ws) => ws.on('framereceived', (f) => frames.push(String(f.payload))));
  return async () => {
    await page.waitForLoadState('networkidle');
    const bodies = await Promise.all(responses.map(async (res) => ({ url: res.url(), body: await res.text().catch(() => '') })));
    return [...bodies, ...frames.map((body) => ({ url: 'websocket', body }))];
  };
}

function expectNone(items, secrets) {
  expect(items.length).toBeGreaterThan(0);
  for (const { url, body } of items) {
    for (const secret of secrets) expect(body, `${secret} in ${url}`).not.toContain(secret);
  }
}

async function logIn(page, email, password = PASSWORD) {
  await page.locator('#account').getByRole('button', { name: 'Log in', exact: true }).click();
  await sheet(page).getByLabel('Email').fill(email);
  await sheet(page).getByLabel('Password').fill(password);
  await sheet(page).getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(sheet(page)).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  // The first-visit walkthrough on search would cover the header.
  await page.addInitScript(() => { try { localStorage.setItem('swingmate.firstVisitDone', '1'); } catch { /* */ } });
  await page.route('https://tile.openstreetmap.org/**', (route) => route.fulfill({ path: TILE, contentType: 'image/png' }));
});

test('AC-003-1 AC-021-3 a signed-in seeker never receives the host address, email or phone, from search to chat', async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, 'sweep');
  const session = await createMember(request, email, 'Sol');
  const id = await startConversation(request, session, ALWAYS_FREE, 'Hi, is the room free for my R&R?', perthDay(7), perthDay(14));
  const collect = record(page);
  const stay = `in=${perthDay(7)}&out=${perthDay(21)}`;

  await page.goto(`/search.html?place=${BALDIVIS}&${stay}`);
  await logIn(page, email);
  await expect(page.locator('.result-card').first()).toBeVisible();
  await page.goto(`/listing.html?id=${ONE_TAKEN}&${stay}`);
  await expect(page.locator('#host-block')).toContainText('Seed Host');
  await page.goto(`/messages.html?c=${id}`);
  await expect(page.locator('#thread')).toContainText('Hi, is the room free for my R&R?');
  await page.goto('/messages.html');
  await expect(page.locator(`[data-conversation="${id}"]`)).toBeVisible();

  const items = await collect();
  expect(items.some(({ url }) => url.includes('/rest/v1/'))).toBe(true);
  expectNone(items, HOST_SECRETS);
});

test('AC-023-1 the host reading an inquiry never receives the seeker email, in the inbox or live', async ({ page, request }, testInfo) => {
  const email = uniqueEmail(testInfo, 'sweepseeker');
  const session = await createMember(request, email, 'Rio');
  const id = await startConversation(request, session, ONE_TAKEN, 'Hello from Rio', perthDay(7), perthDay(14));
  const collect = record(page);

  await page.goto('/messages.html');
  await logIn(page, SEED_HOST.email, SEED_HOST.password);
  await page.goto(`/messages.html?c=${id}`);
  await expect(page.locator('#inquirer-card')).toContainText('About Rio');
  // A live message arrives over Realtime while the host has the conversation open.
  await page.waitForTimeout(1500);
  const sent = await request.post(`${local.url}/rest/v1/messages`, {
    headers: { apikey: local.anonKey, authorization: `Bearer ${session.access_token}`, 'content-type': 'application/json' },
    data: { conversation_id: id, sender_id: session.user.id, kind: 'text', body: 'A second line from Rio' },
  });
  expect(sent.ok()).toBe(true);
  await expect(page.locator('#thread')).toContainText('A second line from Rio');

  const items = await collect();
  expectNone(items, [email]);
  expect(await page.content()).not.toContain(email);
});

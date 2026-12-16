// The message pass in the UAT (UC-008, UC-042, DEC-020) against the local Supabase and its Edge
// Functions. Stripe is never called (CLAUDE.md §4.4): the checkout answer is faked in the page and
// the webhook gets an event signed with the local-only secret, as Stripe would send it (SEC-28).
// Billing is one switch for the whole base, so these tests run alone, after the rest
// (playwright.config.js), and leave billing off.
import { test, expect } from '@playwright/test';
import { PASSWORD, SEED_ADMIN, SEED_HOST, authPost, createMember, local, requireLocalSupabase, sheet, startConversation, uniqueEmail } from './auth-helpers.js';
import { datesOf } from './date-range-helpers.js';
import { LOCAL_WEBHOOK_SECRET, signPayload } from '../../supabase/functions/_shared/stripe.js';

test.beforeAll(requireLocalSupabase);
test.describe.configure({ mode: 'serial' });

const ALWAYS_FREE = '00000000-0000-0000-0000-00000000f001'; // Baldivis, Seed Host
const TILE = new URL('./fixtures/tile.png', import.meta.url).pathname;

function perthDay(offset = 0) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Perth' }).format(new Date());
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

async function logIn(page, email, password = PASSWORD) {
  await page.locator('#account').getByRole('button', { name: 'Log in', exact: true }).click();
  await sheet(page).getByLabel('Email').fill(email);
  await sheet(page).getByLabel('Password').fill(password);
  await sheet(page).getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(sheet(page)).toBeHidden();
}

async function setBilling(request, mode) {
  const login = await authPost(request, 'token?grant_type=password', SEED_ADMIN);
  const { access_token: token } = await login.json();
  const res = await request.post(`${local.url}/rest/v1/rpc/set_billing_mode`, {
    headers: { apikey: local.anonKey, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    data: { p_mode: mode },
  });
  expect(res.ok()).toBe(true);
}

// What Stripe sends when the payment goes through (INT-008 step 4).
async function stripePaid(request, userId, id) {
  const payload = JSON.stringify({
    id: `evt_${id}`, type: 'checkout.session.completed', livemode: false,
    data: { object: { id: `cs_test_${id}`, mode: 'payment', payment_status: 'paid', client_reference_id: userId, payment_intent: `pi_${id}`, amount_total: 1500, currency: 'aud' } },
  });
  return request.post(`${local.url}/functions/v1/stripe-webhook`, {
    headers: { 'content-type': 'application/json', 'stripe-signature': await signPayload(payload, LOCAL_WEBHOOK_SECRET) },
    data: payload,
  });
}

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.fulfill({ path: TILE, contentType: 'image/png' }));
});

test.afterAll(async ({ request }) => {
  await setBilling(request, 'off');
});

test('AC-042-2 with billing off the first message goes with no pass offer', async ({ page, request }, testInfo) => {
  await setBilling(request, 'off');
  const email = uniqueEmail(testInfo, 'free');
  await createMember(request, email, 'Fen');
  await page.goto(`/listing.html?id=${ALWAYS_FREE}&in=${perthDay(7)}&out=${perthDay(21)}`);
  await logIn(page, email);
  const box = page.locator('#message-box');
  await box.getByLabel('Message').fill('Hi, is the room free?');
  await box.getByRole('button', { name: 'Send message' }).click();
  await expect(page.locator('#message-title')).toHaveText('Message sent to Seed Host');
  await expect(page.locator('#pass-sheet')).toHaveCount(0);
});

test('AC-042-1 an admin turns billing on from the panel', async ({ page }) => {
  await page.goto('/admin.html#billing');
  await logIn(page, SEED_ADMIN.email, SEED_ADMIN.password);
  const billing = page.locator('#billing');
  await expect(billing.locator('#billing-mode')).toHaveText('Off');
  await billing.getByRole('button', { name: 'Turn on' }).click();
  await expect(billing.locator('#billing-confirm-text')).toContainText('people need a pass');
  await billing.getByRole('button', { name: 'Yes, change it' }).click();
  await expect(billing.locator('#billing-mode')).toHaveText('On');
  await expect(billing.getByRole('button', { name: 'Turn off' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('admin-billing.png'), fullPage: true });
});

test('AC-008-1 AC-008-4 without a pass Send offers one; after paying, the draft goes with one tap', async ({ page, request }, testInfo) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setBilling(request, 'on');
  const email = uniqueEmail(testInfo, 'pass');
  const session = await createMember(request, email, 'Pia');

  await page.goto(`/listing.html?id=${ALWAYS_FREE}&in=${perthDay(7)}&out=${perthDay(21)}`);
  await logIn(page, email);
  const box = page.locator('#message-box');
  await box.getByLabel('Message').fill('Hi, I work 8:6 out of Perth. Is the room free?');
  await box.getByRole('button', { name: 'Send message' }).click();

  const offer = page.locator('#pass-sheet');
  await expect(offer.getByRole('heading', { name: 'Message any host for 30 days' })).toBeVisible();
  await expect(offer.locator('#pass-price')).toHaveText('A$15, one payment, no auto-renew');
  await expect(offer.locator('#pass-test-mode')).toContainText('4242 4242 4242 4242');
  await page.screenshot({ path: testInfo.outputPath('pass-offer.png') });

  // Stripe stands in: the payment is confirmed to the webhook, and Checkout sends the person back.
  expect((await stripePaid(request, session.user.id, `${Date.now()}${testInfo.project.name}`)).status()).toBe(200);
  await page.route('**/functions/v1/checkout', async (route) => {
    const { return_url: back } = route.request().postDataJSON();
    const url = new URL(back);
    url.searchParams.set('pass', 'paid');
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, url: url.toString() }) });
  });
  await offer.getByRole('button', { name: 'Get a pass' }).click();

  await expect(page.locator('#message-pass')).toHaveText(/^Pass active until \d{1,2} \w{3}$/);
  await expect(page).not.toHaveURL(/pass=paid/);
  await expect(box.getByLabel('Message')).toHaveValue('Hi, I work 8:6 out of Perth. Is the room free?');
  // AC-008-4: the dates come back with the text (QA pass, Dec 2026).
  expect(await datesOf(box)).toEqual({ start: perthDay(7), end: perthDay(21) });
  await box.getByRole('button', { name: 'Send message' }).click();
  await expect(page.locator('#message-title')).toHaveText('Message sent to Seed Host');
  await page.screenshot({ path: testInfo.outputPath('pass-sent.png') });

  // UC-008 A2: the account shows the pass.
  await page.goto('/account.html');
  await expect(page.locator('#message-pass-line')).toHaveText(/^Message pass: active until \d{1,2} \w{3}$/);
  expect(errors).toEqual([]);
});

test('AC-008-7 with billing on, the host replies with no pass and never sees the offer', async ({ page, request }, testInfo) => {
  await setBilling(request, 'off');
  const session = await createMember(request, uniqueEmail(testInfo, 'hostreply'), 'Hal');
  const id = await startConversation(request, session, ALWAYS_FREE, 'Is the room free next swing?', perthDay(7), perthDay(14));
  await setBilling(request, 'on');
  await page.goto('/messages.html');
  await logIn(page, SEED_HOST.email, SEED_HOST.password);
  await page.goto(`/messages.html?c=${id}`);
  await expect(page.locator('#thread')).toContainText('Is the room free next swing?');
  await page.getByPlaceholder('Write a message…').fill('Yes, it is free.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.locator('#thread .bubble').last()).toContainText('Yes, it is free.');
  await expect(page.locator('#pass-sheet')).toHaveCount(0);
  await expect(page.getByText('Message any host for 30 days')).toHaveCount(0);
});

test('UC-008 E1 a cancelled payment comes back with the draft and no charge', async ({ page, request }, testInfo) => {
  await setBilling(request, 'on');
  const email = uniqueEmail(testInfo, 'cancel');
  await createMember(request, email, 'Cal');
  await page.goto(`/listing.html?id=${ALWAYS_FREE}&in=${perthDay(7)}&out=${perthDay(21)}`);
  await logIn(page, email);
  const box = page.locator('#message-box');
  await box.getByLabel('Message').fill('Is it still free in two weeks?');
  await box.getByRole('button', { name: 'Send message' }).click();
  await page.route('**/functions/v1/checkout', async (route) => {
    const url = new URL(route.request().postDataJSON().return_url);
    url.searchParams.set('pass', 'cancelled');
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, url: url.toString() }) });
  });
  await page.locator('#pass-sheet').getByRole('button', { name: 'Get a pass' }).click();
  await expect(page.locator('#message-error')).toHaveText('Payment didn’t go through. You haven’t been charged.');
  await expect(box.getByLabel('Message')).toHaveValue('Is it still free in two weeks?');
});

test('AC-008-2 the webhook refuses an event that Stripe did not sign', async ({ request }, testInfo) => {
  const session = await createMember(request, uniqueEmail(testInfo, 'forged'), 'Fox');
  const payload = JSON.stringify({ id: 'evt_forged', type: 'checkout.session.completed', livemode: false,
    data: { object: { id: `cs_forged_${Date.now()}`, mode: 'payment', payment_status: 'paid', client_reference_id: session.user.id } } });
  const res = await request.post(`${local.url}/functions/v1/stripe-webhook`, {
    headers: { 'content-type': 'application/json', 'stripe-signature': await signPayload(payload, 'whsec_attacker') },
    data: payload,
  });
  expect(res.status()).toBe(400);
  const status = await request.post(`${local.url}/rest/v1/rpc/billing_status`, {
    headers: { apikey: local.anonKey, authorization: `Bearer ${session.access_token}`, 'content-type': 'application/json' }, data: {},
  });
  expect((await status.json()).pass_ends_at).toBeNull();
});

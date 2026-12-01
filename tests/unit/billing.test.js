// The message pass (business-rules.md §13b, UC-008, INT-008, SEC-28): the words in core/billing.js
// and the Stripe logic of the Edge Functions, with a fake Stripe (CLAUDE.md §4.4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPassEnd, formatPrice, nextPassWindow, passActive, returnState } from '../../core/billing.js';
import { canStartConversation } from '../../core/messaging.js';
import {
  LOCAL_WEBHOOK_SECRET, checkoutForm, returnUrl, runCheckout, runWebhook, signPayload, verifySignature,
} from '../../supabase/functions/_shared/stripe.js';

const SECRET = 'whsec_unit_test';
const NOW_S = 1_800_000_000;
const SETTINGS = { mode: 'on', price_cents: 1500, currency: 'aud', pass_days: 30 };
const USER = { id: '00000000-0000-4000-8000-000000000001', email: 'ana@example.com' };
const BACK = 'https://swingmate.au/listing.html?id=abc&in=2026-12-10&out=2026-12-20';

test('BR-PAY-002 the price is shown as the final amount in AUD', () => {
  assert.equal(formatPrice(1500), 'A$15');
  assert.equal(formatPrice(1550), 'A$15.50');
  assert.equal(formatPassEnd('2026-12-31T05:00:00Z'), '31 Dec');
});

test('AC-008-5 a pass lasts 30 days and is valid only while paid', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  const { startsAt, endsAt } = nextPassWindow(null, 30, now);
  assert.equal(startsAt, '2026-12-01T00:00:00.000Z');
  assert.equal(endsAt, '2026-12-31T00:00:00.000Z');
  const pass = { status: 'paid', starts_at: startsAt, ends_at: endsAt };
  assert.equal(passActive(pass, new Date('2026-12-30T23:59:00Z')), true);
  assert.equal(passActive(pass, new Date('2026-12-31T00:00:00Z')), false);
  assert.equal(passActive({ ...pass, status: 'refunded' }, now), false);
});

test('BR-PAY-002 buying with a pass still running starts the new one when it ends', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  assert.deepEqual(nextPassWindow('2026-12-10T00:00:00Z', 30, now), { startsAt: '2026-12-10T00:00:00.000Z', endsAt: '2027-01-09T00:00:00.000Z' });
  assert.equal(nextPassWindow('2026-11-10T00:00:00Z', 30, now).startsAt, now.toISOString());
});

test('AC-008-1 with billing on and no pass a new conversation is refused, an existing one goes on', () => {
  const profile = { emailVerified: true, displayName: 'Ana', baseSuburbId: 1, isSeeking: true, termsAcceptedAt: '2026-11-01', status: 'active' };
  const ctx = { profile, listingStatus: 'active', billingOn: true, hasActivePass: false };
  assert.deepEqual(canStartConversation(ctx), { ok: false, reason: 'pass' });
  assert.deepEqual(canStartConversation({ ...ctx, hasConversation: true }), { ok: true, append: true });
  assert.deepEqual(canStartConversation({ ...ctx, hasActivePass: true }), { ok: true, append: false });
  assert.deepEqual(canStartConversation({ ...ctx, billingOn: false }), { ok: true, append: false });
});

test('UC-008 the page knows how it came back from Stripe', () => {
  assert.equal(returnState('paid'), 'paid');
  assert.equal(returnState('cancelled'), 'cancelled');
  assert.equal(returnState('other'), null);
});

test('AC-008-2 SEC-28 only a Stripe signature with the right secret and a recent time is valid', async () => {
  const payload = '{"id":"evt_1"}';
  const header = await signPayload(payload, SECRET, NOW_S);
  assert.equal(await verifySignature(payload, header, SECRET, NOW_S), true);
  assert.equal(await verifySignature(payload, header, 'whsec_other', NOW_S), false);
  assert.equal(await verifySignature('{"id":"evt_2"}', header, SECRET, NOW_S), false);
  assert.equal(await verifySignature(payload, header, SECRET, NOW_S + 301), false);
  assert.equal(await verifySignature(payload, '', SECRET, NOW_S), false);
  assert.equal(await verifySignature(payload, 't=1,v1=', SECRET, NOW_S), false);
});

test('UC-008 Stripe only sends people back to our own listing pages', () => {
  assert.equal(returnUrl(BACK, 'paid'), 'https://swingmate.au/listing.html?id=abc&in=2026-12-10&out=2026-12-20&pass=paid');
  assert.equal(returnUrl('https://malbeldas.github.io/swingmate/listing.html?id=abc', 'cancelled'), 'https://malbeldas.github.io/swingmate/listing.html?id=abc&pass=cancelled');
  assert.equal(returnUrl('https://evil.example/listing.html?id=abc', 'paid'), null);
  assert.equal(returnUrl('https://swingmate.au/account.html', 'paid'), null);
  assert.equal(returnUrl('not a url', 'paid'), null);
});

test('INT-008 the Checkout Session is one AUD line with the person and the way back', () => {
  const form = checkoutForm({ userId: USER.id, email: USER.email, settings: SETTINGS, back: { paid: 'p', cancelled: 'c' } });
  assert.equal(form.get('mode'), 'payment');
  assert.equal(form.get('payment_method_types[0]'), 'card');
  assert.equal(form.get('line_items[0][price_data][currency]'), 'aud');
  assert.equal(form.get('line_items[0][price_data][unit_amount]'), '1500');
  assert.equal(form.get('client_reference_id'), USER.id);
  assert.equal(form.get('success_url'), 'p');
  assert.equal(form.get('cancel_url'), 'c');
});

function fakeStripe(response = { ok: true, json: { url: 'https://checkout.stripe.com/c/pay/cs_test_1' } }) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (response.throws) throw new Error('down');
    return { ok: response.ok, json: async () => response.json };
  };
  return { calls, fetchImpl };
}
const store = (over = {}) => ({ billing: async () => SETTINGS, profileReady: async () => true, ...over });

test('UC-008 step 3 checkout returns the Stripe URL for a signed-in person with billing on', async () => {
  const stripe = fakeStripe();
  const res = await runCheckout({ user: USER, body: { return_url: BACK }, store: store(), key: 'sk_test_123', fetchImpl: stripe.fetchImpl });
  assert.deepEqual(res, { status: 200, body: { ok: true, url: 'https://checkout.stripe.com/c/pay/cs_test_1' } });
  assert.equal(stripe.calls[0].url, 'https://api.stripe.com/v1/checkout/sessions');
  assert.equal(stripe.calls[0].init.headers.authorization, 'Bearer sk_test_123');
});

test('AC-008-6 checkout refuses a live key and never calls Stripe', async () => {
  const stripe = fakeStripe();
  const res = await runCheckout({ user: USER, body: { return_url: BACK }, store: store(), key: 'sk_live_123', fetchImpl: stripe.fetchImpl });
  assert.equal(res.status, 503);
  assert.equal(res.body.reason, 'unavailable');
  assert.equal(stripe.calls.length, 0);
});

test('UC-008 checkout refuses without a session, with billing off, without a profile or a good return page', async () => {
  const stripe = fakeStripe();
  const run = (over) => runCheckout({ user: USER, body: { return_url: BACK }, store: store(), key: 'sk_test_1', fetchImpl: stripe.fetchImpl, ...over });
  assert.equal((await run({ user: null })).status, 401);
  assert.equal((await run({ store: store({ billing: async () => ({ ...SETTINGS, mode: 'off' }) }) })).body.reason, 'off');
  assert.equal((await run({ store: store({ profileReady: async () => false }) })).body.reason, 'profile');
  assert.equal((await run({ body: { return_url: 'https://evil.example/listing.html?id=1' } })).body.reason, 'return_url');
  assert.equal(stripe.calls.length, 0);
});

test('UC-008 E3 checkout says payments are unavailable when Stripe fails', async () => {
  for (const response of [{ throws: true }, { ok: false, json: { error: {} } }]) {
    const stripe = fakeStripe(response);
    const res = await runCheckout({ user: USER, body: { return_url: BACK }, store: store(), key: 'sk_test_1', fetchImpl: stripe.fetchImpl });
    assert.deepEqual(res, { status: 503, body: { ok: false, reason: 'unavailable' } });
  }
});

function event(type, object, livemode = false) {
  return JSON.stringify({ id: 'evt_1', type, livemode, data: { object } });
}
const PAID = { id: 'cs_test_1', mode: 'payment', payment_status: 'paid', client_reference_id: USER.id, payment_intent: 'pi_1', amount_total: 1500, currency: 'aud' };
function fakeStore() {
  const granted = [];
  const refunded = [];
  return {
    granted, refunded,
    grantPass: async (p) => { granted.push(p); return {}; },
    refundPass: async (pi) => { refunded.push(pi); return {}; },
  };
}

test('AC-008-2 a signed checkout.session.completed creates the pass', async () => {
  const payload = event('checkout.session.completed', PAID);
  const s = fakeStore();
  const res = await runWebhook({ payload, signature: await signPayload(payload, SECRET, NOW_S), secret: SECRET, store: s, nowS: NOW_S });
  assert.deepEqual(res, { status: 200, body: { ok: true } });
  assert.deepEqual(s.granted, [{ userId: USER.id, checkoutId: 'cs_test_1', paymentIntent: 'pi_1', amountCents: 1500, currency: 'aud', livemode: false }]);
});

test('AC-008-2 T-11 an unsigned or forged event creates nothing', async () => {
  const payload = event('checkout.session.completed', PAID);
  const s = fakeStore();
  assert.equal((await runWebhook({ payload, signature: '', secret: SECRET, store: s, nowS: NOW_S })).status, 400);
  const forged = await signPayload(payload, 'whsec_attacker', NOW_S);
  assert.equal((await runWebhook({ payload, signature: forged, secret: SECRET, store: s, nowS: NOW_S })).status, 400);
  assert.deepEqual(s.granted, []);
});

test('SEC-28 the public local secret only works against the local base', async () => {
  const payload = event('checkout.session.completed', PAID);
  const signature = await signPayload(payload, LOCAL_WEBHOOK_SECRET, NOW_S);
  const s = fakeStore();
  assert.equal((await runWebhook({ payload, signature, secret: LOCAL_WEBHOOK_SECRET, isLocal: false, store: s, nowS: NOW_S })).status, 500);
  assert.equal((await runWebhook({ payload, signature, secret: LOCAL_WEBHOOK_SECRET, isLocal: true, store: s, nowS: NOW_S })).status, 200);
  assert.equal(s.granted.length, 1);
});

test('BR-PAY-006 a live event or an unpaid session never becomes a pass', async () => {
  const s = fakeStore();
  for (const payload of [event('checkout.session.completed', PAID, true), event('checkout.session.completed', { ...PAID, payment_status: 'unpaid' })]) {
    const res = await runWebhook({ payload, signature: await signPayload(payload, SECRET, NOW_S), secret: SECRET, store: s, nowS: NOW_S });
    assert.equal(res.status, 200);
  }
  assert.deepEqual(s.granted, []);
});

test('BR-PAY-005 a refund ends the pass by its payment', async () => {
  const payload = event('charge.refunded', { id: 'ch_1', payment_intent: 'pi_1' });
  const s = fakeStore();
  const res = await runWebhook({ payload, signature: await signPayload(payload, SECRET, NOW_S), secret: SECRET, store: s, nowS: NOW_S });
  assert.equal(res.status, 200);
  assert.deepEqual(s.refunded, ['pi_1']);
});

test('AC-008-3 a failed grant answers 500 so Stripe retries the same event', async () => {
  const payload = event('checkout.session.completed', PAID);
  const s = { ...fakeStore(), grantPass: async () => ({ error: { message: 'db down' } }) };
  const res = await runWebhook({ payload, signature: await signPayload(payload, SECRET, NOW_S), secret: SECRET, store: s, nowS: NOW_S });
  assert.equal(res.status, 500);
});

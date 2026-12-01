// Stripe Checkout for the message pass (INT-008, business-rules.md §13b). Plain JS with Web Crypto,
// so it runs the same in the Edge Functions (Deno) and in node:test. Stripe is reached only through
// the fetch passed in: tests never call the real Stripe (CLAUDE.md §4.4).

// Where Stripe may send the person back: our own sites only, never a URL chosen by someone else.
export const RETURN_ORIGINS = [
  'https://swingmate.au', 'https://www.swingmate.au', 'https://malbeldas.github.io',
  'http://localhost:4173', 'http://127.0.0.1:4173',
];

// A webhook secret written in config.toml for the local Supabase and CI only. It is public, so a
// function outside the local base refuses it (SEC-28).
export const LOCAL_WEBHOOK_SECRET = 'whsec_local_e2e_only';

const SIGNATURE_TOLERANCE_S = 300; // SEC-28: 5 minutes

const enc = new TextEncoder();

async function hmacHex(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// The Stripe-Signature header for a payload, as Stripe builds it. Used by the tests and the E2E.
export async function signPayload(payload, secret, timestamp = Math.floor(Date.now() / 1000)) {
  return `t=${timestamp},v1=${await hmacHex(secret, `${timestamp}.${payload}`)}`;
}

// SEC-28: true only when one v1 signature matches and the timestamp is within 5 minutes.
export async function verifySignature(payload, header, secret, nowS = Math.floor(Date.now() / 1000)) {
  if (!payload || !header || !secret) return false;
  const parts = header.split(',').map((p) => p.trim().split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v ?? '');
  if (!Number.isFinite(t) || !sigs.length || Math.abs(nowS - t) > SIGNATURE_TOLERANCE_S) return false;
  const expected = await hmacHex(secret, `${t}.${payload}`);
  return sigs.some((s) => safeEqual(s, expected));
}

// The page that asked for the pass, checked and with ?pass= set; null when it isn't one of ours.
export function returnUrl(raw, outcome) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (!RETURN_ORIGINS.includes(url.origin) || !url.pathname.endsWith('/listing.html') || !url.searchParams.get('id')) return null;
  url.searchParams.set('pass', outcome);
  url.hash = '';
  return url.toString();
}

// The form Stripe's API takes to create a Checkout Session (INT-008 step 2).
export function checkoutForm({ userId, email, settings, back }) {
  const form = new URLSearchParams();
  form.set('mode', 'payment');
  // Cards only: a delayed method (BECS) would confirm later, through an event the webhook doesn't take.
  form.set('payment_method_types[0]', 'card');
  form.set('line_items[0][quantity]', '1');
  form.set('line_items[0][price_data][currency]', settings.currency);
  form.set('line_items[0][price_data][unit_amount]', String(settings.price_cents));
  form.set('line_items[0][price_data][product_data][name]', `SwingMate message pass · ${settings.pass_days} days`);
  form.set('client_reference_id', userId);
  if (email) form.set('customer_email', email);
  form.set('metadata[user_id]', userId);
  form.set('payment_intent_data[metadata][user_id]', userId);
  form.set('success_url', back.paid);
  form.set('cancel_url', back.cancelled);
  return form;
}

// UC-008 step 3: the Edge Function `checkout`.
// user: the caller's auth user, or null. store.billing() -> { mode, price_cents, currency, pass_days };
// store.profileReady(userId) -> boolean. key: STRIPE_SECRET_KEY. Returns { status, body }.
export async function runCheckout({ user, body, store, key, fetchImpl }) {
  if (!user?.id) return { status: 401, body: { ok: false, reason: 'unauthorized' } };
  const settings = await store.billing();
  if (settings?.mode !== 'on') return { status: 409, body: { ok: false, reason: 'off' } };
  if (!(await store.profileReady(user.id))) return { status: 409, body: { ok: false, reason: 'profile' } };
  // BR-PAY-006: test keys only until Q-29 is closed.
  if (!/^sk_test_/.test(key ?? '')) return { status: 503, body: { ok: false, reason: 'unavailable' } };
  const paid = returnUrl(body?.return_url, 'paid');
  const cancelled = returnUrl(body?.return_url, 'cancelled');
  if (!paid) return { status: 400, body: { ok: false, reason: 'return_url' } };

  const form = checkoutForm({ userId: user.id, email: user.email, settings, back: { paid, cancelled } });
  let res;
  try {
    res = await fetchImpl('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
  } catch {
    return { status: 503, body: { ok: false, reason: 'unavailable' } };
  }
  const session = await res.json().catch(() => null);
  if (!res.ok || !session?.url) return { status: 503, body: { ok: false, reason: 'unavailable' } };
  return { status: 200, body: { ok: true, url: session.url } };
}

// UC-008 step 5: the Edge Function `stripe-webhook`. Answers 400 to anything not signed by Stripe.
// store.grantPass({ userId, checkoutId, paymentIntent, amountCents, currency, livemode }) and
// store.refundPass(paymentIntent). Returns { status, body }.
export async function runWebhook({ payload, signature, secret, isLocal, store, nowS }) {
  if (!secret || (secret === LOCAL_WEBHOOK_SECRET && !isLocal)) return { status: 500, body: { ok: false, reason: 'secret' } };
  if (!(await verifySignature(payload, signature, secret, nowS))) return { status: 400, body: { ok: false, reason: 'signature' } };
  let event;
  try { event = JSON.parse(payload); } catch { return { status: 400, body: { ok: false, reason: 'payload' } }; }
  // BR-PAY-006: a live event is never turned into a pass while only test mode is allowed.
  if (event.livemode) return { status: 200, body: { ok: true, ignored: 'livemode' } };
  const obj = event.data?.object ?? {};

  if (event.type === 'checkout.session.completed') {
    const userId = obj.client_reference_id ?? obj.metadata?.user_id;
    if (obj.mode !== 'payment' || obj.payment_status !== 'paid' || !userId) return { status: 200, body: { ok: true, ignored: 'unpaid' } };
    const { error } = await store.grantPass({
      userId, checkoutId: obj.id, paymentIntent: obj.payment_intent ?? null,
      amountCents: obj.amount_total, currency: obj.currency, livemode: false,
    });
    // A failure answers 500 so Stripe retries the same event; grant_pass ignores a repeat (AC-008-3).
    return error ? { status: 500, body: { ok: false, reason: 'grant' } } : { status: 200, body: { ok: true } };
  }
  if (event.type === 'charge.refunded') {
    if (!obj.payment_intent) return { status: 200, body: { ok: true, ignored: 'no_intent' } };
    const { error } = await store.refundPass(obj.payment_intent);
    return error ? { status: 500, body: { ok: false, reason: 'refund' } } : { status: 200, body: { ok: true } };
  }
  return { status: 200, body: { ok: true, ignored: event.type } };
}

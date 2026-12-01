// The message pass (business-rules.md §13b, UC-008, UC-042). Pure: dates and prices in, words out.
// The base decides whether a pass is needed (start_conversation, BR-PAY-003); this file only says
// the same thing to the person and computes what grant_pass computes, for the tests.

export const PASS_TEXTS = {
  offerTitle: (days) => `Message any host for ${days} days`,
  offerPrice: (price) => `${price}, one payment, no auto-renew`,
  offerBody: 'One pass lets you start as many conversations as you like. Hosts never pay, and conversations you start keep going after the pass ends.',
  getPass: 'Get a pass',
  notNow: 'Not now',
  redirecting: 'Taking you to Stripe…',
  testMode: 'Test mode: use card 4242 4242 4242 4242, any future date and any CVC. No real money moves.',
  cancelled: 'Payment didn’t go through. You haven’t been charged.',
  confirming: 'We’re confirming your payment. This can take a minute.',
  checkAgain: 'Check again',
  unavailable: 'Payments aren’t available right now. Try again in a few minutes.',
  active: (end) => `Pass active until ${end}`,
  none: 'No pass',
  accountLine: (end) => (end ? `Message pass: active until ${end}` : 'Message pass: none. You only need one to start a new conversation.'),
};

// "A$15" or "A$15.50": the final price, as the Australian Consumer Law asks (BR-PAY-002).
export function formatPrice(cents, currency = 'aud') {
  const value = cents / 100;
  const amount = Number.isInteger(value) ? String(value) : value.toFixed(2);
  return currency.toLowerCase() === 'aud' ? `A$${amount}` : `${amount} ${currency.toUpperCase()}`;
}

const endFmt = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', timeZone: 'Australia/Perth' });
// "31 Dec", in Perth's day like the rest of the pilot (BR-AVL-005).
export function formatPassEnd(iso) {
  return iso ? endFmt.format(new Date(iso)) : null;
}

// BR-PAY-002: a pass is valid while paid and between its start and end.
export function passActive(pass, now = new Date()) {
  if (!pass || pass.status !== 'paid') return false;
  const t = now.getTime();
  return new Date(pass.starts_at).getTime() <= t && t < new Date(pass.ends_at).getTime();
}

// BR-PAY-002: a new pass starts now, or when the current one ends if it is still running.
export function nextPassWindow(currentEnd, days, now = new Date()) {
  const startMs = currentEnd && new Date(currentEnd).getTime() > now.getTime() ? new Date(currentEnd).getTime() : now.getTime();
  return { startsAt: new Date(startMs).toISOString(), endsAt: new Date(startMs + days * 86400000).toISOString() };
}

// What the listing page does with ?pass= after Stripe sends the person back (UC-008 steps 6, E1).
export function returnState(param) {
  if (param === 'paid') return 'paid';
  if (param === 'cancelled') return 'cancelled';
  return null;
}

// Admin panel, "Billing" (UC-042).
export const BILLING_TEXTS = {
  tab: 'Billing',
  title: 'Billing',
  intro: 'Test mode only (Stripe test keys). With billing on, starting a new conversation needs a message pass. Hosts never pay.',
  turnOn: 'Turn on',
  turnOff: 'Turn off',
  confirmOn: 'Turn billing on? From now on, people need a pass to start a new conversation.',
  confirmOff: 'Turn billing off? Everyone can start conversations for free again.',
  confirm: 'Yes, change it',
  loadFailed: 'We couldn’t load billing. Try again.',
  saveFailed: 'We couldn’t change billing. Try again.',
};

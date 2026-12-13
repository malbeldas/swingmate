// The message pass offer (UC-008 steps 1 to 3, BR-PAY-002, BR-PAY-004). It asks the Edge Function
// `checkout` for a Stripe Checkout URL and goes there; the draft waits in the session meanwhile
// (BR-ACC-005). Native <dialog> like the other sheets. No Stripe script runs on our pages (SEC-22).
import { getClient } from '../db.js';
import { el } from './dom.js';
import { trackEvent } from '../events.js';
import { PASS_TEXTS, formatPrice } from '../../core/billing.js';
import { setBusy } from './busy.js';

let dialog;

function build() {
  dialog = el('dialog', { class: 'sheet', 'aria-labelledby': 'pass-title', id: 'pass-sheet' },
    el('div', { class: 'sheet-head' },
      el('span', { class: 'sheet-step micro' }, 'Message pass'),
      el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: () => dialog.close() }, '×')),
    el('div', { class: 'sheet-body stack' }));
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  document.body.append(dialog);
}

// The page to come back to: this one, without an old ?pass=.
function backHere() {
  const url = new URL(location.href);
  url.searchParams.delete('pass');
  url.hash = '';
  return url.toString();
}

// status: billing_status() of the person. listingId: for the events.
export function openPassSheet({ status, listingId }) {
  if (!dialog) build();
  const error = el('p', { class: 'form-error', id: 'pass-error', role: 'alert', hidden: true });
  const go = el('button', { type: 'button', class: 'btn btn-primary btn-block', id: 'get-pass' }, PASS_TEXTS.getPass);
  go.addEventListener('click', async () => {
    setBusy(go, true, PASS_TEXTS.redirecting);
    error.hidden = true;
    trackEvent('checkout_started', { listing_id: listingId });
    const db = await getClient();
    const { data, error: fnError } = await db.functions.invoke('checkout', { body: { return_url: backHere() } });
    if (fnError || !data?.ok || !data.url) {
      error.textContent = PASS_TEXTS.unavailable;
      error.hidden = false;
      setBusy(go, false);
      return;
    }
    location.assign(data.url);
  });
  // Back from Stripe without paying, the page can return from the browser's cache mid-wait.
  window.addEventListener('pageshow', (e) => { if (e.persisted) setBusy(go, false); }, { once: true });

  dialog.querySelector('.sheet-body').replaceChildren(
    el('h2', { id: 'pass-title', tabindex: '-1' }, PASS_TEXTS.offerTitle(status.pass_days)),
    el('p', { class: 'lead', id: 'pass-price' }, PASS_TEXTS.offerPrice(formatPrice(status.price_cents, status.currency))),
    el('p', {}, PASS_TEXTS.offerBody),
    el('p', { class: 'notice', id: 'pass-test-mode' }, PASS_TEXTS.testMode),
    error,
    go,
    el('button', { type: 'button', class: 'btn-text', onclick: () => dialog.close() }, PASS_TEXTS.notNow));
  trackEvent('pass_offer_shown', { listing_id: listingId });
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('#pass-title').focus();
}

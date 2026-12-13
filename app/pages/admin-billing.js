// Admin panel, "Billing" (UC-042, BR-PAY-001): turn the message pass on or off for the UAT. Counts
// only: no names or payments of anyone reach this view.
import { getClient } from '../db.js';
import { el, loadingState } from '../ui/dom.js';
import { BILLING_TEXTS, formatPrice } from '../../core/billing.js';

// rerender(focusSelector) redraws the page.
export function createBilling(rerender) {
  const s = { data: null, error: '', busy: false, confirm: false };

  async function load() {
    s.error = '';
    const db = await getClient();
    const { data, error } = await db.rpc('billing_overview');
    s.data = error ? null : data;
    if (error) s.error = BILLING_TEXTS.loadFailed;
    rerender('#billing-title');
  }

  async function setMode(mode) {
    s.busy = true;
    s.error = '';
    rerender();
    const db = await getClient();
    const { error } = await db.rpc('set_billing_mode', { p_mode: mode });
    s.busy = false;
    s.confirm = false;
    if (error) {
      s.error = BILLING_TEXTS.saveFailed;
      return rerender('#billing-error');
    }
    return load();
  }

  function view() {
    const d = s.data;
    const on = d?.mode === 'on';
    const next = on ? 'off' : 'on';
    return el('section', { class: 'card stack', id: 'billing', 'aria-labelledby': 'billing-title' },
      el('div', { class: 'stack-tight' },
        el('h1', { id: 'billing-title', tabindex: '-1' }, BILLING_TEXTS.title),
        el('p', { class: 'small text-2' }, BILLING_TEXTS.intro)),
      s.error && el('p', { class: 'form-error', role: 'alert', id: 'billing-error' }, s.error),
      !d && !s.error && loadingState('Loading…'),
      d && el('dl', { class: 'billing-facts', id: 'billing-facts' },
        el('dt', {}, 'Status'), el('dd', { id: 'billing-mode' }, on ? 'On' : 'Off'),
        el('dt', {}, 'Pass'), el('dd', {}, `${formatPrice(d.price_cents, d.currency)} · ${d.pass_days} days`),
        el('dt', {}, 'Active listings'), el('dd', { id: 'billing-listings' }, String(d.active_listings)),
        el('dt', {}, 'Passes running'), el('dd', { id: 'billing-passes' }, String(d.active_passes))),
      d && !s.confirm && el('button', { type: 'button', class: 'btn btn-primary btn-sm', id: 'billing-toggle', disabled: s.busy,
        onclick: () => { s.confirm = true; rerender('#billing-confirm'); } }, on ? BILLING_TEXTS.turnOff : BILLING_TEXTS.turnOn),
      d && s.confirm && el('div', { class: 'stack-tight' },
        el('p', { class: 'notice', id: 'billing-confirm-text' }, on ? BILLING_TEXTS.confirmOff : BILLING_TEXTS.confirmOn),
        el('div', { class: 'cta-row' },
          el('button', { type: 'button', class: 'btn btn-primary btn-sm', id: 'billing-confirm', disabled: s.busy, 'aria-busy': s.busy && 'true', onclick: () => setMode(next) }, BILLING_TEXTS.confirm),
          el('button', { type: 'button', class: 'btn-text', onclick: () => { s.confirm = false; rerender('#billing-toggle'); } }, 'Cancel'))));
  }

  return { load, view };
}

// app/ui/busy.js: the waiting state of a button (design-system.md, Botón, "cargando"). Pure enough to
// test with a stand-in button: it only reads and writes disabled, attributes and child nodes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUSY_LABELS, busyClick, isBusy, setBusy, whileBusy } from '../../app/ui/busy.js';

function fakeButton(text = 'Log in', { disabled = false } = {}) {
  const attrs = new Map();
  const b = {
    disabled,
    childNodes: [{ text }],
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    removeAttribute: (k) => attrs.delete(k),
    replaceChildren: (...nodes) => { b.childNodes = nodes; },
    get textContent() { return b.childNodes.map((n) => n.text).join(''); },
    set textContent(value) { b.childNodes = [{ text: value }]; },
  };
  return b;
}

test('busy button: spinner flag, no second tap, -ing words, then back as it was', () => {
  const b = fakeButton('Log in');
  setBusy(b, true, BUSY_LABELS.logIn);
  assert.equal(b.getAttribute('aria-busy'), 'true');
  assert.equal(b.disabled, true);
  assert.equal(b.textContent, 'Logging in…');
  setBusy(b, false);
  assert.equal(b.getAttribute('aria-busy'), null);
  assert.equal(b.disabled, false);
  assert.equal(b.textContent, 'Log in');
});

test('busy button without a label keeps its words (the spinner alone says it)', () => {
  const b = fakeButton('Save');
  const icon = b.childNodes[0];
  setBusy(b, true);
  assert.equal(b.textContent, 'Save');
  setBusy(b, false);
  assert.equal(b.childNodes[0], icon);
});

test('a button that was disabled before stays disabled after the wait', () => {
  const b = fakeButton('Delete', { disabled: true });
  setBusy(b, true);
  setBusy(b, false);
  assert.equal(b.disabled, true);
});

test('setting busy twice keeps the first state to go back to', () => {
  const b = fakeButton('Send');
  setBusy(b, true, 'Sending…');
  setBusy(b, true, 'Still sending…');
  setBusy(b, false);
  assert.equal(b.textContent, 'Send');
  assert.equal(b.disabled, false);
});

test('setBusy with no button does nothing', () => {
  assert.doesNotThrow(() => { setBusy(null, true); setBusy(undefined, false); });
});

test('whileBusy: busy during the work, free after, and a tap meanwhile does not run it again', async () => {
  const b = fakeButton('Publish');
  let runs = 0;
  let release;
  const first = whileBusy(b, 'Publishing…', () => { runs += 1; return new Promise((r) => { release = r; }); });
  assert.equal(isBusy(b), true);
  assert.equal(b.textContent, 'Publishing…');
  const second = await whileBusy(b, 'Publishing…', () => { runs += 1; });
  assert.equal(second, undefined);
  release('done');
  assert.equal(await first, 'done');
  assert.equal(runs, 1);
  assert.equal(isBusy(b), false);
  assert.equal(b.textContent, 'Publish');
});

test('whileBusy gives the button back even when the work fails', async () => {
  const b = fakeButton('Save');
  await assert.rejects(whileBusy(b, 'Saving…', async () => { throw new Error('offline'); }));
  assert.equal(isBusy(b), false);
  assert.equal(b.disabled, false);
  assert.equal(b.textContent, 'Save');
});

test('busyClick uses the pressed button and passes the event on', async () => {
  const b = fakeButton('Remove');
  let seen = null;
  const handler = busyClick(async (e) => { seen = e; assert.equal(isBusy(b), true); }, BUSY_LABELS.removing);
  const event = { currentTarget: b };
  await handler(event);
  assert.equal(seen, event);
  assert.equal(isBusy(b), false);
});

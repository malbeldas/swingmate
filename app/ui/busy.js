// A button that is waiting for the server (design-system.md, Botón, state "cargando"): a small
// spinner beside its words, an "-ing" label when one says it better ("Logging in…"), and no second
// tap. Without it a tap looks like it did nothing (Maxi, 9 Dec 2026). The spinner is CSS
// (.btn[aria-busy="true"]::before), so the button keeps its size and colours while it waits.

const before = new WeakMap();

// on: true while the work runs. label: the words to show meanwhile; omitted, the words stay.
export function setBusy(button, on, label) {
  if (!button) return;
  if (on) {
    if (!before.has(button)) before.set(button, { disabled: button.disabled, children: label ? [...button.childNodes] : null });
    button.setAttribute('aria-busy', 'true');
    button.disabled = true;
    if (label) button.textContent = label;
    return;
  }
  const saved = before.get(button);
  before.delete(button);
  button.removeAttribute('aria-busy');
  if (!saved) return;
  button.disabled = saved.disabled;
  if (saved.children) button.replaceChildren(...saved.children);
}

export function isBusy(button) {
  return button?.getAttribute('aria-busy') === 'true';
}

// Runs work() with the button busy and gives it back as it was, even when work() throws. A tap
// while it is busy does nothing, so a slow answer can't send the same thing twice.
export async function whileBusy(button, label, work) {
  if (isBusy(button)) return undefined;
  setBusy(button, true, label);
  try {
    return await work();
  } finally {
    setBusy(button, false);
  }
}

// The -ing words for the buttons that wait (en-AU, the interface language).
export const BUSY_LABELS = {
  signUp: 'Creating your account…',
  logIn: 'Logging in…',
  verify: 'Checking the code…',
  resend: 'Sending a new code…',
  sendLink: 'Sending the link…',
  saving: 'Saving…',
  opening: (name) => `Opening ${name}…`,
  removing: 'Removing…',
  checking: 'Checking…',
  uploading: 'Uploading…',
  loggingOut: 'Logging out…',
  downloading: 'Preparing your file…',
  deleting: 'Deleting…',
  blocking: 'Blocking…',
  searching: 'Searching…',
};

// An onclick that keeps its button busy until work(event) is done. label: as in setBusy.
export function busyClick(work, label) {
  return (e) => whileBusy(e.currentTarget, label, () => work(e));
}

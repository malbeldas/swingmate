// Logging in and out is a moment, not a jump (Maxi, 2 Dec 2026): the page cross-fades from one
// state to the other (View Transitions where the browser has them) and a short note says what
// happened. Nothing moves for people who ask for reduced motion; the note still shows.
import { el } from './dom.js';

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
export const OAUTH_RETURN_KEY = 'swingmate.oauthReturn';
const MAX_WAIT = 1500; // never hold the page longer than this for the new state to draw

export const SESSION_TEXTS = {
  in: 'You’re logged in',
  out: 'You’re logged out',
};

// Runs `update` (it may return a promise) inside a cross-fade when the browser can do one.
export async function swapState(update) {
  const run = () => Promise.race([Promise.resolve().then(update), new Promise((r) => setTimeout(r, MAX_WAIT))]);
  if (reduced() || typeof document.startViewTransition !== 'function') return update();
  document.documentElement.classList.add('session-swap');
  try {
    const transition = document.startViewTransition(run);
    await transition.finished.catch(() => {});
  } finally {
    document.documentElement.classList.remove('session-swap');
  }
}

let toast = null;
let timer = null;
// A small note at the bottom of the screen, read out by screen readers. kind: 'in' | 'out'.
export function sessionToast(kind) {
  if (!toast) {
    toast = el('p', { class: 'session-toast', id: 'session-toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(toast);
  }
  toast.replaceChildren(el('span', { class: 'session-toast-dot', 'aria-hidden': 'true' }), SESSION_TEXTS[kind]);
  toast.dataset.kind = kind;
  toast.classList.remove('show');
  void toast.offsetWidth;
  toast.classList.add('show');
  clearTimeout(timer);
  timer = setTimeout(() => toast.classList.remove('show'), 3200);
}

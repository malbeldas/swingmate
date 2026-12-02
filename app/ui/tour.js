// A guided tour (DEC-016, UC-002 A0): the page dims, a ring lights the real control the step is
// about, and a small window beside it says what it does, with Back, Next and Skip. While it is
// open the page is still: no scrolling and no clicks behind it, so the window always stays next to
// its control (Maxi, 2 Dec 2026). Escape or Skip ends it. Steps whose control isn't on the page
// are left out.
import { el } from './dom.js';

const GAP = 14;

// steps: [{ target: selector, title, text, actions?: () => Node[] }]
// onDone(reason): 'skip' | 'finish'. Returns { close } or null when no step has its control.
export function startTour({ id = 'tour', label = 'Tour', steps, finishLabel = 'Done', onDone = () => {} }) {
  if (document.querySelector('.tour-pop')) return null; // one tour at a time
  const live = steps.filter((s) => document.querySelector(s.target));
  if (!live.length) return null;
  let current = 0;
  let target = null;

  const ring = el('div', { class: 'tour-ring', 'aria-hidden': 'true' });
  // Takes every click, wheel and touch outside the window.
  const shield = el('div', { class: 'tour-shield', 'aria-hidden': 'true' });
  const stop = (e) => e.preventDefault();
  shield.addEventListener('wheel', stop, { passive: false });
  shield.addEventListener('touchmove', stop, { passive: false });
  const arrow = el('span', { class: 'tour-arrow', 'aria-hidden': 'true' });
  const body = el('div', { class: 'tour-body stack-tight' });
  const back = el('button', { type: 'button', class: 'btn btn-text tour-back', onclick: () => go(current - 1) }, 'Back');
  const next = el('button', { type: 'button', class: 'btn btn-primary btn-sm tour-next', onclick: () => (current < live.length - 1 ? go(current + 1) : close('finish')) });
  const pop = el('section', { class: 'tour-pop', id, role: 'dialog', 'aria-modal': 'true', 'aria-label': label },
    arrow,
    el('button', { type: 'button', class: 'icon-btn tour-close', id: `${id}-close`, 'aria-label': 'Skip tour', onclick: () => close('skip') }, '×'),
    body,
    el('div', { class: 'tour-nav' },
      el('button', { type: 'button', class: 'btn-text tour-skip', onclick: () => close('skip') }, 'Skip tour'),
      el('span', { class: 'tour-buttons' }, back, next)));

  function place() {
    if (!target) return;
    const r = target.getBoundingClientRect();
    const pad = 6;
    Object.assign(ring.style, { top: `${r.top - pad}px`, left: `${r.left - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const w = Math.min(340, vw - 32);
    pop.style.width = `${w}px`;
    const h = pop.offsetHeight;
    const below = r.bottom + GAP + h <= vh || r.top - GAP - h < 0;
    const top = below ? r.bottom + pad + GAP : r.top - pad - GAP - h;
    const left = Math.max(16, Math.min(r.left + r.width / 2 - w / 2, vw - w - 16));
    Object.assign(pop.style, { top: `${Math.max(8, Math.min(top, vh - h - 8))}px`, left: `${left}px` });
    pop.dataset.side = below ? 'below' : 'above';
    arrow.style.left = `${Math.max(18, Math.min(r.left + r.width / 2 - left, w - 18))}px`;
  }

  function go(i) {
    current = Math.max(0, Math.min(live.length - 1, i));
    const step = live[current];
    target = document.querySelector(step.target);
    if (!target) { live.splice(current, 1); return live.length ? go(Math.min(current, live.length - 1)) : close('finish'); }
    body.replaceChildren(...[
      el('p', { class: 'micro tour-count' }, `${current + 1} of ${live.length}`),
      el('h2', { class: 'tour-title' }, step.title),
      el('p', { class: 'small text-2' }, step.text),
      step.actions && el('div', { class: 'cta-row' }, step.actions()),
    ].filter(Boolean)); // replaceChildren would print "undefined" for a step without actions
    back.hidden = current === 0;
    next.textContent = current < live.length - 1 ? 'Next' : finishLabel;
    target.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    pop.classList.remove('tour-in');
    void pop.offsetWidth;
    pop.classList.add('tour-in');
    place();
    setTimeout(place, 350); // after the smooth scroll lands
  }

  const onMove = () => requestAnimationFrame(place);
  const onKey = (e) => {
    if (e.key === 'Escape') return close('skip');
    if (e.key !== 'Tab') return;
    // Focus stays inside the window while the tour is open.
    const focusable = [...pop.querySelectorAll('button:not([hidden]), a[href]')].filter((n) => !n.closest('[hidden]'));
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    else if (!pop.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  };
  function close(reason) {
    window.removeEventListener('scroll', onMove, true);
    window.removeEventListener('resize', onMove);
    document.removeEventListener('keydown', onKey);
    ring.remove();
    shield.remove();
    pop.remove();
    document.documentElement.classList.remove('tour-open');
    onDone(reason);
  }

  document.documentElement.classList.add('tour-open');
  document.body.append(shield, ring, pop);
  window.addEventListener('scroll', onMove, true);
  window.addEventListener('resize', onMove);
  document.addEventListener('keydown', onKey);
  go(0);
  next.focus({ preventScroll: true });
  return { close };
}

// An interactive walkthrough (DEC-016, UC-002 A0): numbered steps people can jump between, each
// with a short text, an optional real action and a small moving picture of the step. The pictures
// are explainers, labelled "Example", never listings (BR-TRU-006).
// Used by the first visit on the results page and by how-it-works.html.
import { el } from './dom.js';
import { playCells } from './motion.js';

// steps: [{ title, text, demo: () => Node, actions?: () => Node[] }]
// The skip button and the last step's finish button both call onDone; the caller keeps the flag.
export function walkthrough({ id, label, steps, skipLabel = 'Skip', finishLabel = 'Done', onDone = null, headingLevel = 'h3' }) {
  let current = 0;
  const tabs = steps.map((step, i) => el('li', {},
    el('button', { type: 'button', class: 'walk-tab', 'data-step': String(i), onclick: () => go(i) }, step.title)));
  const copy = el('div', { class: 'walk-copy stack-tight', 'aria-live': 'polite' });
  const demo = el('div', { class: 'walk-demo', 'aria-hidden': 'true' });
  const back = el('button', { type: 'button', class: 'btn btn-text walk-back', onclick: () => go(current - 1) }, 'Back');
  const next = el('button', { type: 'button', class: 'btn btn-primary btn-sm walk-next', onclick: () => (current < steps.length - 1 ? go(current + 1) : onDone?.('finish')) });
  const dots = el('span', { class: 'walk-dots', 'aria-hidden': 'true' }, steps.map(() => el('span', { class: 'walk-dot' })));

  function go(i) {
    current = Math.max(0, Math.min(steps.length - 1, i));
    const step = steps[current];
    tabs.forEach((li, j) => {
      const button = li.firstChild;
      if (j === current) button.setAttribute('aria-current', 'step'); else button.removeAttribute('aria-current');
      li.classList.toggle('done', j < current);
    });
    [...dots.children].forEach((dot, j) => dot.classList.toggle('on', j === current));
    copy.replaceChildren(
      el('p', { class: 'micro walk-count' }, `Step ${current + 1} of ${steps.length}`),
      el(headingLevel, { class: 'walk-title' }, step.title),
      el('p', { class: 'text-2' }, step.text),
      step.actions && el('div', { class: 'cta-row' }, step.actions()));
    demo.replaceChildren(step.demo());
    demo.querySelectorAll('[data-play]').forEach(playCells);
    back.hidden = current === 0;
    next.textContent = current < steps.length - 1 ? 'Next' : finishLabel;
    if (current === steps.length - 1 && !onDone) next.hidden = true; else next.hidden = false;
  }

  const box = el('section', { class: 'walk card', id, 'aria-label': label },
    el('div', { class: 'walk-head' },
      el('p', { class: 'micro eyebrow' }, label),
      onDone && el('button', { type: 'button', class: 'btn-text walk-skip', id: id && `${id}-close`, onclick: () => onDone('skip') }, skipLabel)),
    el('ol', { class: 'walk-steps' }, tabs),
    el('div', { class: 'walk-panel' }, copy, demo),
    el('div', { class: 'walk-nav' }, dots, el('span', { class: 'walk-buttons' }, back, next)));
  go(0);
  box.go = go;
  return box;
}

// ---------------------------------------------------------------------------------------------
// The pictures. Small, fixed and labelled; the real numbers come from the page when it has them.
// ---------------------------------------------------------------------------------------------

const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const tag = () => el('span', { class: 'tag' }, 'Example');

// An 8:6 swing over two weeks: 8 nights on site, then 6 in town (the first of them the night home).
export function rosterDemo() {
  const kinds = [...Array(8).fill('away'), 'travel', ...Array(5).fill('home')];
  return el('div', { class: 'demo stack-tight' },
    el('div', { class: 'demo-head' }, el('strong', {}, '8:6 roster'), tag()),
    el('div', { class: 'strip demo-strip', 'data-play': '' },
      kinds.map((kind, i) => el('span', { class: `night ${kind}` }, el('span', { class: 'dow' }, DAYS[i % 7]), String(i + 1)))),
    el('div', { class: 'legend' },
      el('span', {}, el('span', { class: 'swatch away' }), 'On site'),
      el('span', {}, el('span', { class: 'swatch travel' }), 'Flying home'),
      el('span', {}, el('span', { class: 'swatch home' }), 'In town')),
    el('p', { class: 'small demo-result' }, 'You need a bed 6 nights in every 14.'));
}

// A home card as the results draw it: the fit label and the nights it is free for.
export function fitDemo() {
  const need = (i) => i >= 8;
  return el('div', { class: 'demo demo-card stack-tight' },
    el('div', { class: 'demo-head' },
      el('span', { class: 'demo-photo' }, houseIcon()),
      el('span', { class: 'stack-tight demo-card-text' }, el('strong', {}, 'Room in a shared house'), el('span', { class: 'small text-2' }, 'Baldivis, WA · $180 a week')),
      tag()),
    el('span', { class: 'fit-badge demo-badge' }, 'Great roster fit'),
    el('div', { class: 'strip demo-strip demo-weeks', 'data-play': '' },
      Array.from({ length: 14 }, (_, i) => el('span', { class: `night ${need(i) ? 'free need' : 'off'}` }))),
    el('p', { class: 'small demo-result' }, 'Free for all 6 nights you need.'));
}

// The first message, sent from the home; the account comes only at "Send".
export function messageDemo() {
  return el('div', { class: 'demo demo-chat stack-tight' },
    el('div', { class: 'demo-head' }, el('strong', {}, 'Message the host'), tag()),
    el('p', { class: 'bubble mine' }, 'Hi, I work 8:6 out of Perth. Is the room free for my nights in town?'),
    el('p', { class: 'bubble theirs' }, 'Yes, it is. I’m on site those weeks. Want to see it on Saturday?'),
    el('p', { class: 'small demo-result' }, 'Your email and mobile stay private.'));
}

// The host side: the calendar fills from the host's own roster.
export function hostCalendarDemo() {
  const kinds = [...Array(7).fill('free'), ...Array(7).fill('off')];
  return el('div', { class: 'demo stack-tight' },
    el('div', { class: 'demo-head' }, el('strong', {}, 'Your room’s nights'), tag()),
    el('div', { class: 'strip demo-strip', 'data-play': '' },
      kinds.map((kind, i) => el('span', { class: `night ${kind}` }, el('span', { class: 'dow' }, DAYS[i % 7]), String(i + 1)))),
    el('div', { class: 'legend' },
      el('span', {}, el('span', { class: 'swatch free' }), 'Free while you’re on site'),
      el('span', {}, el('span', { class: 'swatch off' }), 'You’re home')),
    el('p', { class: 'small demo-result' }, 'Your roster fills the calendar. Change any night.'));
}

export function verifyDemo() {
  const row = (text) => el('li', { class: 'demo-check' }, tick(), text);
  return el('div', { class: 'demo stack-tight' },
    el('div', { class: 'demo-head' }, el('strong', {}, 'Before you publish'), tag()),
    el('ul', { class: 'demo-checks', 'data-play': '' }, row('Email verified'), row('Mobile verified'), row('Photos and price added')),
    el('span', { class: 'pill' }, 'Live in search'));
}

export function hostMessageDemo() {
  return el('div', { class: 'demo demo-chat stack-tight' },
    el('div', { class: 'demo-head' }, el('strong', {}, 'New message'), tag()),
    el('span', { class: 'fit-badge demo-badge' }, 'Great roster fit'),
    el('p', { class: 'bubble theirs' }, 'Hi, I’m on a 7:7 too, opposite to yours. Could I take the room while you’re on site?'),
    el('p', { class: 'small demo-result' }, 'Reply, block or report from the chat.'));
}

function houseIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '28');
  svg.setAttribute('height', '28');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of ['M3 11l9-7 9 7', 'M5 10v10h14V10', 'M10 20v-6h4v6']) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function tick() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M5 12l5 5 9-10');
  svg.append(path);
  return svg;
}

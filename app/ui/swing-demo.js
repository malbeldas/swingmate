// Two opposite swings and the room between them, from today (UC-001, DEC-016): the picture that
// says what SwingMate is. An explainer with no names, prices or photos, never a listing
// (BR-TRU-006). Used by How it works and, smaller, by the home (V3 → V4, Maxi 2 Dec 2026).
import { oppositeSwingDemo } from '../../core/onboarding.js';
import { el } from './dom.js';

// Seen by someone looking for a room, or (host.html) by the host: same picture, their names.
const SWING_ROWS = {
  seeker: [
    ['host', 'The host', '7 on site, 7 at home', (d) => d.host],
    ['you', 'You', 'The opposite swing', (d) => d.you],
    ['room', 'The room', 'Yours while the host is on site', (d) => d.room],
  ],
  host: [
    ['host', 'You', '7 on site, 7 at home', (d) => d.host],
    ['you', 'Your swing mate', 'The opposite swing', (d) => d.you],
    ['room', 'Your room', 'Theirs while you’re on site', (d) => d.room],
  ],
};
const SWING_TEXT = {
  seeker: { away: 'on site', home: 'home in town', yours: 'your night in the room', host: 'the host’s night' },
  host: { away: 'on site', home: 'home in town', yours: 'your swing mate’s night', host: 'your night' },
};

export function swingRows(today, days = 28, view = 'seeker') {
  const demo = oppositeSwingDemo(today, days);
  const span = days === 28 ? 'next four weeks' : `next ${days} days`;
  const text = SWING_TEXT[view];
  return SWING_ROWS[view].map(([key, name, line, kind]) => el('div', { class: `swing-row ${key}` },
    el('div', { class: 'swing-who' }, el('strong', {}, name), el('span', { class: 'small text-2' }, line)),
    el('div', { class: 'swing-cells', role: 'list', 'aria-label': `${name}: ${span}` },
      demo.map((d) => el('span', { class: `swing-cell ${kind(d)}`, role: 'listitem', 'aria-label': `${d.day}: ${text[kind(d)]}` }, String(d.day))))));
}

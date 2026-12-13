// Two opposite swings and the room between them, from today (UC-001, DEC-016): the picture that
// says what SwingMate is. An explainer with no names, prices or photos, never a listing
// (BR-TRU-006). Used by How it works and, smaller, by the home (V3 → V4, Maxi 2 Dec 2026).
import { oppositeSwingDemo, shiftText, swingPlay } from '../../core/onboarding.js';
import { ROSTER_PATTERNS } from '../../core/roster.js';
import { fitLabel } from '../../core/fit.js';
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

// "One home. Two swings." played with (Maxi + Tomás, 10 Dec 2026): the same three rows, plus a
// slider that moves the seeker's swing and, where `patterns` is on, the roster chips. Cells change
// colour in place, one after the other, so people see the nights move instead of a redraw. The fit
// line is the real BR-FIT-001 class with its BR-FIT-002 label, never a percentage.

const ROOM_TEXT = { yours: 'your night in the room', clash: 'you need it, the host is home', host: 'not needed' };
const nightsWord = (n) => (n === 1 ? 'night' : 'nights');

export function swingPlayer(figure, { today, days = 28, patterns = false, view = 'seeker' }) {
  const rowsSlot = figure.querySelector('.swing-rows');
  const state = { pattern: ROSTER_PATTERNS.findIndex((p) => p.label === '7:7'), shift: 0 };
  const names = view === 'host' ? ['You', 'Your swing mate', 'Your room'] : ['The host', 'You', 'The room'];
  const rows = ['host', 'you', 'room'].map((key, r) => {
    const line = el('span', { class: 'small text-2' });
    const cells = el('div', { class: 'swing-cells', role: 'list', 'aria-label': `${names[r]}: next ${days} days` });
    rowsSlot.append(el('div', { class: `swing-row ${key}` }, el('div', { class: 'swing-who' }, el('strong', {}, names[r]), line), cells));
    return { key, line, cells };
  });

  const label = el('label', { class: 'small', for: `${figure.id}-shift` });
  const range = el('input', { type: 'range', id: `${figure.id}-shift`, class: 'shift-range', step: '1', value: '0' });
  const nudge = (delta, text) => el('button', { type: 'button', class: 'icon-btn shift-nudge', 'aria-label': text, onclick: () => set({ shift: state.shift + delta }) },
    el('span', { 'aria-hidden': 'true' }, delta < 0 ? '‹' : '›'));
  const result = el('p', { class: 'play-result', 'aria-live': 'polite' });
  const chips = patterns ? el('div', { class: 'segmented roster-chips', role: 'group', 'aria-label': 'Roster' },
    ROSTER_PATTERNS.map((p, i) => el('button', { type: 'button', 'aria-pressed': String(i === state.pattern), onclick: () => set({ pattern: i, shift: 0 }) }, p.label))) : null;
  figure.querySelector('.play-controls')?.remove(); // safe to mount twice
  figure.append(el('div', { class: 'play-controls' },
    chips,
    el('div', { class: 'shift' }, label, el('div', { class: 'shift-row' }, nudge(-1, 'A day earlier'), range, nudge(1, 'A day later'))),
    result));
  range.addEventListener('input', () => set({ shift: Number(range.value) }));

  function set(change) {
    Object.assign(state, change);
    const { daysOn, daysOff } = ROSTER_PATTERNS[state.pattern];
    const half = Math.floor((daysOn + daysOff) / 2);
    state.shift = Math.max(-half, Math.min(half, state.shift));
    Object.assign(range, { min: String(-half), max: String(half), value: String(state.shift) });
    chips?.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === state.pattern)));
    const play = swingPlay(today, days, { daysOn, daysOff, shift: state.shift });
    rows[0].line.textContent = `${daysOn} on site, ${daysOff} at home`;
    rows[1].line.textContent = shiftText(state.shift);
    rows[2].line.textContent = view === 'host' ? 'Theirs while you’re on site' : 'Yours while the host is on site';
    label.textContent = shiftText(state.shift);
    for (const row of rows) {
      const kinds = play.cells.map((c) => c[row.key]);
      if (row.cells.children.length !== kinds.length) {
        // CSSOM, not a style attribute: the CSP (style-src 'self') refuses inline styles.
        row.cells.replaceChildren(...play.cells.map((c, i) => {
          const cell = el('span', { class: 'swing-cell', role: 'listitem' }, String(c.day));
          cell.style.setProperty('--i', String(i));
          return cell;
        }));
      }
      [...row.cells.children].forEach((cell, i) => {
        const c = play.cells[i];
        const kind = kinds[i];
        const text = row.key === 'room' ? ROOM_TEXT[kind] : kind === 'away' ? 'on site' : 'home in town';
        cell.className = `swing-cell ${kind}`;
        cell.setAttribute('aria-label', `${c.day}: ${text}`);
      });
    }
    const { fitClass, free, needed } = play.fit;
    result.replaceChildren(
      el('strong', { class: `fit-${fitClass}` }, fitLabel(fitClass, false) ?? 'Not a fit'),
      free === needed ? `The room is yours all ${needed} ${nightsWord(needed)} you’re in town.` : `The room is yours ${free} of the ${needed} ${nightsWord(needed)} you’re in town.`);
  }
  set({});
  return { set };
}

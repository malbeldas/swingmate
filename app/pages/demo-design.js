// Design demo (Maxi, 10 Dec 2026): "One home. Two swings." played with, on a page apart from the
// real screens. Pure logic from core/ (BR-ROS-002, BR-FIT-001, BR-FIT-002); works without a database.
import { swingPlayer } from '../ui/swing-demo.js';
import { el } from '../ui/dom.js';
import { attachDateRange, dateRangeMarkup } from '../ui/date-range.js';
import { ROSTER_PATTERNS } from '../../core/roster.js';
import { addDays } from '../../core/dates.js';

// BR-AVL-005: the pilot runs in WA, so "today" is Perth's date.
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Perth' }).format(new Date());

swingPlayer(document.getElementById('swing-demo'), { today, days: 28, patterns: true });
swingPlayer(document.getElementById('home-swing'), { today, days: 14 });

// Full-width hero with a guided form (Maxi, 13 Dec 2026). The real calendar and the BR-ROS-002
// rosters; the search itself is not wired in the demo.
const guide = document.getElementById('dv-guide');
if (guide) {
  const seek = document.getElementById('dv-seek');
  const host = document.getElementById('dv-host');
  const status = document.getElementById('dv-guide-status');
  guide.addEventListener('change', (e) => {
    if (e.target.name !== 'dv-who') return;
    seek.hidden = e.target.value !== 'seek';
    host.hidden = e.target.value !== 'host';
    status.textContent = '';
  });
  const place = document.getElementById('dv-place');
  const placeChips = [...document.querySelectorAll('#dv-place-chips .dv-chip')];
  placeChips.forEach((chip) => chip.addEventListener('click', () => {
    place.value = chip.dataset.place;
    placeChips.forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
  }));
  place.addEventListener('input', () => placeChips.forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.place === place.value))));
  placeChips.forEach((c) => c.setAttribute('aria-pressed', 'false'));

  const when = document.getElementById('dv-when');
  when.append(dateRangeMarkup({ id: 'dv-dates', label: 'When are you in town?' }));
  when.querySelector('.date-range-label').append(' ', el('span', { class: 'text-2' }, '(optional)'));
  attachDateRange(when.querySelector('.date-range'), { title: 'Your dates', min: today, max: addDays(today, 365) });

  const rosterBox = document.getElementById('dv-roster');
  const note = document.getElementById('dv-roster-note');
  const chips = [...ROSTER_PATTERNS.map((p) => p.label), 'Other'].map((label) => el('button', { type: 'button', class: 'dv-chip', 'aria-pressed': 'false' }, label));
  chips.forEach((chip) => chip.addEventListener('click', () => {
    const on = chip.getAttribute('aria-pressed') !== 'true';
    chips.forEach((c) => c.setAttribute('aria-pressed', String(c === chip && on)));
    note.textContent = !on ? 'With your roster we show the nights you’re actually in town.'
      : chip.textContent === 'Other' ? 'Next you set your own days on and off.'
        : `${chip.textContent}: next you pick the day your swing starts.`;
  }));
  rosterBox.append(...chips);

  guide.addEventListener('submit', (e) => {
    e.preventDefault();
    status.textContent = place.value ? 'Design demo: the search isn’t wired here yet.' : 'Tell us where you’re looking first.';
    if (!place.value) place.focus();
  });
}

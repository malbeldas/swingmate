// The host landing (host.html, Maxi 3 Dec 2026), shared with the home's "I have a room" view.
// The calculator reads the host's own roster the other way round (BR-ROS-003): the room is free
// every night they're on site. Money is worked out only from the price they type (BR-TRU-006).
// The roster is kept for this session like the visitor's (BR-ROS-006), so signing up can offer to
// save it, and the price waits in sessionStorage for the wizard's price step (a number, no
// personal data). Without a database the page still works: only the account menu needs it.
import { addDays, dayNumber, mod } from '../../core/dates.js';
import { ROSTER_PATTERNS, makeRoster } from '../../core/roster.js';
import { freePerCycle, hostValue, parseHostPrice, roomFreeNights } from '../../core/hosting.js';
import { readHostPrice, writeHostPrice } from '../host-price.js';
import { writeVisitorRoster } from '../visitor-roster.js';
import { swingRows } from './swing-demo.js';
import { el } from './dom.js';
import { playCells, reveal } from './motion.js';

const WEEKS = 4;

function todayInPerth() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Perth' }).format(new Date());
}

function nextMonday(iso) {
  // 1970-01-01 (day 0) was a Thursday, so Monday is day number 4 mod 7.
  return addDays(iso, mod(4 - dayNumber(iso), 7) || 7);
}

const dayFmt = new Intl.DateTimeFormat('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const asDate = (iso) => new Date(dayNumber(iso) * 86400000);

function readRoster(form) {
  const pattern = ROSTER_PATTERNS[Number(form.pattern.value)];
  return makeRoster({
    daysOn: pattern.daysOn,
    daysOff: pattern.daysOff,
    anchor: form.anchor.value,
    fliesHomeLastDay: form.fliesHome.checked,
    fliesOutFirstDay: form.fliesOut.checked,
  });
}

const ICONS = {
  free: ['M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7', 'M3 14h18', 'M7 9V7h4v2'], // a bed
  home: ['M4 11l8-6 8 6', 'M6 10v9h12v-9', 'M10 19v-5h4v5'], // a house
};

function icon(kind) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '16', height: '16', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  for (const d of ICONS[kind]) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function render(form, today) {
  if (!form.anchor.value) return;
  const roster = readRoster(form);
  const count = freePerCycle(roster);
  const price = parseHostPrice(form.price.value);
  const value = hostValue(count, price);
  const stat = document.getElementById('host-stat');
  stat.classList.toggle('is-money', price != null && count.free > 0);
  stat.replaceChildren(el('strong', { class: 'stat-num' }, value.big), el('span', { class: 'stat-text' }, ` ${value.unit}`));
  document.getElementById('host-nights-line').textContent = value.nights;
  document.querySelectorAll('#host-roster-chips button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pattern === form.pattern.value)));

  // Lined up under Monday to Sunday: blank days before today, then four weeks of nights.
  const lead = mod(dayNumber(today) - 4, 7);
  const cells = Array.from({ length: lead }, () => el('span', { class: 'night blank', 'aria-hidden': 'true' }));
  roomFreeNights(roster, today, WEEKS * 7).forEach((free, i) => {
    const night = addDays(today, i);
    const kind = free ? 'free' : 'home';
    const label = `${dayFmt.format(asDate(night)).replace(',', '')}: ${free ? 'room free, you’re on site' : 'you’re home'}`;
    cells.push(el('div', { class: `night ${kind}`, role: 'listitem', title: label, 'aria-label': label },
      el('span', { class: 'night-day' }, String(asDate(night).getUTCDate())), icon(kind)));
  });
  const strip = document.getElementById('host-strip');
  strip.replaceChildren(...cells);
  if (strip.dataset.seen) playCells(strip);
}

// Runs once the host sections are in the page: host.html on load, or the home when someone picks
// "I have a room" (Maxi, 13 Dec 2026), which brings in the same sections from host.html.
export function initHostLanding() {
  const today = todayInPerth();
  const form = document.getElementById('host-form');
  for (const [i, p] of ROSTER_PATTERNS.entries()) form.pattern.add(new Option(p.label, String(i)));
  document.getElementById('host-roster-chips').replaceChildren(...ROSTER_PATTERNS.map((p, i) => el('button', {
    type: 'button', 'data-pattern': String(i), 'aria-pressed': String(i === 0),
    onclick: () => { form.pattern.value = String(i); form.pattern.dispatchEvent(new Event('input', { bubbles: true })); },
  }, p.label)));
  form.anchor.value = nextMonday(today);
  form.anchor.min = addDays(today, -365);
  // The rent typed on the home's "I have a room" questions, if any (a number only).
  const typed = readHostPrice();
  if (typed != null && !form.price.value) form.price.value = String(typed);
  form.price.addEventListener('input', () => { form.price.value = form.price.value.replace(/\D/g, ''); });
  // Some of the form's fields sit further down the page (form="host-form"); their events don't reach the form.
  document.addEventListener('input', (event) => {
    if (event.target.form !== form) return;
    render(form, today);
    // BR-ROS-006: kept for this session only, so signing up can offer to save it (AC-002-4).
    writeVisitorRoster(readRoster(form));
    writeHostPrice(parseHostPrice(form.price.value));
  });
  form.addEventListener('submit', (e) => e.preventDefault());
  render(form, today);
  document.getElementById('host-swing-rows').replaceChildren(...swingRows(today, 14, 'host'));

  const strip = document.getElementById('host-strip');
  reveal(document.querySelectorAll('#host-swing, #host-nights .card, .host-benefits li'), (element) => {
    if (element.id === 'host-swing') element.querySelectorAll('.swing-cells').forEach(playCells);
    else if (element.contains(strip)) { strip.dataset.seen = '1'; playCells(strip); }
  });
}

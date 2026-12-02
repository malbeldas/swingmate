// How it works (#20, DEC-016): the two ways in as interactive walkthroughs, the idea of sharing in
// one picture (two opposite swings and the room between them), and the nights calculator with the
// example home, moved here from the home page so the home stays a landing with the search.
// Pure logic from core/ (BR-ROS-003, BR-FIT-001); the example is labelled and is not a listing
// (BR-TRU-006). Without a database the page still works: only the account menu needs it.
import { addDays, dayNumber, mod } from '../../core/dates.js';
import { ROSTER_PATTERNS, cycleLength, makeRoster, nightKind, neededBlocks, neededNights } from '../../core/roster.js';
import { HORIZON_NIGHTS, cardLine, computeFit, fitLabel } from '../../core/fit.js';
import { oppositeSwingDemo } from '../../core/onboarding.js';
import { writeVisitorRoster } from '../visitor-roster.js';
import { initAccountMenu } from '../ui/account-menu.js';
import { el } from '../ui/dom.js';
import { playCells, reveal } from '../ui/motion.js';
import { fitDemo, hostCalendarDemo, hostMessageDemo, messageDemo, rosterDemo, verifyDemo, walkthrough } from '../ui/walkthrough.js';

const WEEKS = 4;
const KIND_LABEL = { away: 'away on site', travel: 'flying home, sleeping in town', home: 'in town' };

// The example home on the coming soon page is a swing share: its host is on site whenever the
// visitor is in town, so it is free for every night they need. It is labelled "Example" and is
// not a listing (BR-TRU-006).
const EXAMPLE_AVAILABILITY = '1'.repeat(HORIZON_NIGHTS);

// BR-AVL-005: the pilot runs in WA, so "today" is Perth's date.
function todayInPerth() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Perth' }).format(new Date());
}

function nextMonday(iso) {
  // 1970-01-01 (day 0) was a Thursday, so Monday is day number 4 mod 7.
  return addDays(iso, mod(4 - dayNumber(iso), 7) || 7);
}

const partsFmt = new Intl.DateTimeFormat('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
// "Sun 15 Nov", as in the prototype, without the commas en-AU adds.
const dateFmt = {
  format(date) {
    const p = Object.fromEntries(partsFmt.formatToParts(date).map((x) => [x.type, x.value]));
    return `${p.weekday} ${p.day} ${p.month}`;
  },
};
const dowFmt = new Intl.DateTimeFormat('en-AU', { weekday: 'narrow', timeZone: 'UTC' });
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

function render(form, today) {
  if (!form.anchor.value) return;
  const roster = readRoster(form);
  const cycle = cycleLength(roster);
  const perCycle = neededNights(roster, roster.anchor, cycle).length;
  document.getElementById('nights-summary').textContent = `You need ${perCycle} nights every ${cycle} days`;

  const [next] = neededBlocks(roster, today, cycle * 2);
  const nextStay = document.getElementById('next-stay');
  nextStay.textContent = next
    ? `Next stay in town: ${dateFmt.format(asDate(next[0]))} to ${dateFmt.format(asDate(addDays(next[1], 1)))}`
    : '';

  const strip = document.getElementById('strip');
  const cells = [];
  for (let i = 0; i < WEEKS * 7; i++) {
    const night = addDays(today, i);
    const kind = nightKind(roster, night);
    const cell = document.createElement('div');
    cell.className = `night ${kind}`;
    cell.setAttribute('role', 'listitem');
    cell.title = `${dateFmt.format(asDate(night))}: ${KIND_LABEL[kind]}`;
    cell.setAttribute('aria-label', cell.title);
    const dow = document.createElement('span');
    dow.className = 'dow';
    dow.textContent = dowFmt.format(asDate(night));
    const day = document.createElement('span');
    day.textContent = String(asDate(night).getUTCDate());
    cell.append(dow, day);
    cells.push(cell);
  }
  strip.replaceChildren(...cells);
  renderExample(roster, today);
  // Once the strips have been seen, a new roster fills them again cell by cell.
  if (strip.dataset.seen) { playCells(strip); playCells(document.getElementById('example-strip')); }
}

function nightCell(night, kind, label) {
  const cell = document.createElement('div');
  cell.className = `night ${kind}`;
  cell.setAttribute('role', 'listitem');
  cell.title = `${dateFmt.format(asDate(night))}: ${label}`;
  cell.setAttribute('aria-label', cell.title);
  const dow = document.createElement('span');
  dow.className = 'dow';
  dow.textContent = dowFmt.format(asDate(night));
  const day = document.createElement('span');
  day.textContent = String(asDate(night).getUTCDate());
  cell.append(dow, day);
  return cell;
}

// BR-FIT-001, BR-FIT-002 and BR-FIT-005 with the same core/fit.js the search will use.
function renderExample(roster, today) {
  const needed = neededNights(roster, today, HORIZON_NIGHTS);
  const fit = computeFit(needed, EXAMPLE_AVAILABILITY, today);
  document.getElementById('example-fit').textContent = fitLabel(fit.fitClass, false) ?? '';
  document.getElementById('example-line').textContent = cardLine(fit, { byDates: false });
  const neededSet = new Set(needed);
  const cells = [];
  for (let i = 0; i < WEEKS * 7; i++) {
    const night = addDays(today, i);
    cells.push(neededSet.has(night) ? nightCell(night, 'free', "free, you're in town") : nightCell(night, 'off', "you're on site"));
  }
  document.getElementById('example-strip').replaceChildren(...cells);
}

function initCalculator(today) {
  const form = document.getElementById('roster-form');
  for (const [i, p] of ROSTER_PATTERNS.entries()) {
    form.pattern.add(new Option(`${p.label} (${p.daysOn} on, ${p.daysOff} off)`, String(i)));
  }
  form.anchor.value = nextMonday(today);
  form.anchor.min = addDays(today, -365);
  form.addEventListener('input', () => render(form, today));
  // BR-ROS-006: once the visitor changes the calculator, their roster is kept for this session,
  // so signing up can offer to save it (AC-002-4).
  form.addEventListener('input', () => writeVisitorRoster(readRoster(form)));
  form.addEventListener('submit', (e) => e.preventDefault());
  render(form, today);
}

// Two opposite swings and the room between them, from today (UC-001, DEC-016).
const SWING_ROWS = [
  ['host', 'The host', '7 on site, 7 at home', (d) => d.host],
  ['you', 'You', 'The opposite swing', (d) => d.you],
  ['room', 'The room', 'Yours while the host is on site', (d) => d.room],
];
const SWING_TEXT = { away: 'on site', home: 'home in town', yours: 'your night in the room', host: 'the host’s night' };

function renderSwingDemo(today) {
  const demo = oppositeSwingDemo(today, 28);
  document.getElementById('swing-rows').replaceChildren(...SWING_ROWS.map(([key, name, line, kind]) => el('div', { class: `swing-row ${key}` },
    el('div', { class: 'swing-who' }, el('strong', {}, name), el('span', { class: 'small text-2' }, line)),
    el('div', { class: 'swing-cells', role: 'list', 'aria-label': `${name}: next four weeks` },
      demo.map((d) => el('span', { class: `swing-cell ${kind(d)}`, role: 'listitem', 'aria-label': `${d.day}: ${SWING_TEXT[kind(d)]}` }, String(d.day)))))));
}

// The two ways in, each a walkthrough with a picture of every step.
const TRACKS = {
  seek: () => walkthrough({
    id: 'walk-seek', label: 'Looking for a place', headingLevel: 'h3',
    steps: [
      { title: 'Add your roster', text: 'Search by suburb and add your dates or your roster. We work out the nights you sleep in town, including the night you fly home.', demo: rosterDemo,
        actions: () => [el('a', { class: 'btn btn-secondary btn-sm', href: '#your-nights' }, 'Try it with your roster')] },
      { title: 'See who fits', text: 'Every home shows how many of your nights it’s free for. Great fits come first, and homes that don’t fit never show.', demo: fitDemo },
      { title: 'Message the host', text: 'Ask about the room in SwingMate. You only need an account when you send.', demo: messageDemo },
    ],
  }),
  host: () => walkthrough({
    id: 'walk-host', label: 'Have a room to share', headingLevel: 'h3',
    steps: [
      { title: 'List your room', text: 'Add photos and a weekly price, and mark when it’s free, or let your own roster fill the calendar.', demo: hostCalendarDemo },
      { title: 'Verify and publish', text: 'Verify your email and mobile, check the preview, then publish. Your exact address is never shown.', demo: verifyDemo },
      { title: 'Hear from people who fit', text: 'People whose roster fits your home message you in SwingMate. Reply, block or report from the chat.', demo: hostMessageDemo },
    ],
  }),
};

function initTracks() {
  const slot = document.getElementById('walk-slot');
  const buttons = document.querySelectorAll('#walk-switch button');
  const show = (key) => {
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.track === key)));
    slot.replaceChildren(TRACKS[key]());
  };
  buttons.forEach((b) => b.addEventListener('click', () => show(b.dataset.track)));
  show(location.hash === '#hosting' ? 'host' : 'seek');
}

function initMotion() {
  const strip = document.getElementById('strip');
  reveal(document.querySelectorAll('#sharing, #your-nights .card'), (element) => {
    if (element.id === 'sharing') element.querySelectorAll('.swing-cells').forEach(playCells);
    if (element.contains(strip)) { strip.dataset.seen = '1'; playCells(strip); }
    if (element.querySelector('#example-strip')) playCells(document.getElementById('example-strip'));
  });
}

const today = todayInPerth();
initTracks();
renderSwingDemo(today);
initCalculator(today);
initMotion();
initAccountMenu(document.getElementById('account'));

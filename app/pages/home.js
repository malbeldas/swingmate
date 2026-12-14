import { addDays } from '../../core/dates.js';
import { ROSTER_PATTERNS, rosterSummaryText } from '../../core/roster.js';
import { WEEKS_PER_YEAR, formatMoney, parseHostPrice } from '../../core/hosting.js';
import { writeHostPrice } from '../host-price.js';
import { clearVisitorRoster, readVisitorRoster, writeVisitorRoster } from '../visitor-roster.js';
import { openRosterPicker } from '../ui/roster-picker.js';
import { deleteOwnRoster, getOwnRoster, getSessionUser, onAuthChange, saveOwnRoster } from '../session.js';
import { initAnalytics, track } from '../analytics.js';
import { initAccountMenu } from '../ui/account-menu.js';
import { getClient } from '../db.js';
import { el } from '../ui/dom.js';
import { BUSY_LABELS, setBusy } from '../ui/busy.js';
import { attachDateRange } from '../ui/date-range.js';
import { startTour } from '../ui/tour.js';
import { initHostLanding } from '../ui/host-landing.js';
import { playCells, reveal } from '../ui/motion.js';
import { swingPlayer } from '../ui/swing-demo.js';
import { attachSuburbList, getPlace, resolveSuburb } from '../suburbs.js';
import {
  BATHROOM_LABELS, PLACE_TYPE_LABELS, TEXTS, chosenRadius, searchIssues, searchParamsFor,
} from '../../core/search.js';

const FIRST_VISIT_KEY = 'swingmate.firstVisitDone'; // AC-002-5: same flag as the results page
const HOME_TOUR_KEY = 'swingmate.homeTourDone'; // a flag, no personal data

// BR-AVL-005: the pilot runs in WA, so "today" is Perth's date.
function todayInPerth() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Perth' }).format(new Date());
}

// DEC-019: which buttons get used and whether visitors try the roster example (observability.md §6).
function initTracking() {
  const ctas = { 'cta-instagram': 'instagram_hero', 'cta-try': 'try_roster', 'cta-host': 'instagram_hosts', 'footer-instagram': 'instagram_footer' };
  for (const [id, cta] of Object.entries(ctas)) {
    document.getElementById(id)?.addEventListener('click', () => track('cta_clicked', { cta }));
  }
}

// ---------------------------------------------------------------------------------------------
// Search and the newest homes (UC-001, DEC-018). Only with the base configured; without it the
// page stays the explainer it was.
// ---------------------------------------------------------------------------------------------

// The pilot city, by its ABS SAL code (INT-006). Only picks which homes the home page shows first.
const FEATURED_PLACE_ID = 51230; // Perth
const FEATURED_COUNT = 6;

function initSearch(today) {
  const form = document.getElementById('home-search');
  const known = attachSuburbList(form.place, document.getElementById('home-place-list'));
  // One calendar for check-in and check-out (Maxi, 9 Dec 2026). The start can be up to 12 months ahead (BR-SRC-001).
  const dates = attachDateRange(document.getElementById('home-dates'), { title: 'Your dates', min: today, max: addDays(today, 365) });
  const show = (id, text) => { const box = document.getElementById(id); box.textContent = text; box.hidden = !text; };
  const submitButton = form.querySelector('button[type=submit]');
  // Back to the home from the results, the browser can bring the page back with the button waiting.
  window.addEventListener('pageshow', (e) => { if (e.persisted) setBusy(submitButton, false); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    // The place lookup and then the next page take a moment: the button says so meanwhile.
    setBusy(submitButton, true, BUSY_LABELS.searching);
    const placeId = form.place.value ? await resolveSuburb(form.place.value, known) : null;
    const checkIn = form.checkIn.value || null;
    const checkOut = form.checkOut.value || null;
    const issues = searchIssues({ placeId, checkIn, checkOut }, today);
    form.place.setAttribute('aria-invalid', String(issues.includes('place')));
    show('home-place-error', issues.includes('place') ? TEXTS.chooseLocation : '');
    dates.setInvalid(issues.includes('checkIn') || issues.includes('checkOut'));
    show('home-dates-error', issues.includes('checkIn') ? TEXTS.checkIn : issues.includes('checkOut') ? TEXTS.checkOut : '');
    if (issues.length) return setBusy(submitButton, false); // UC-001 E1/E2
    location.href = `search.html?${searchParamsFor({ placeId, checkIn, checkOut })}`;
  });
  initGuide(form);
  initNavPill();
  initRosterField(today);
  form.hidden = false;
}

// The guided form (Maxi, 13 Dec 2026): "I'm…" switches between the questions for people who need a
// room and for hosts, and the popular places fill the place in one tap.
function initGuide(form) {
  const panels = { seek: document.getElementById('guide-seek'), host: document.getElementById('guide-host') };
  form.addEventListener('change', (e) => {
    if (e.target.name !== 'who') return;
    for (const [who, panel] of Object.entries(panels)) {
      const off = who !== e.target.value;
      panel.inert = off;
      panel.classList.toggle('is-off', off);
    }
    // Hosts see their own picture in the photo slot, and the host door would only repeat the form.
    form.closest('.hero-grid').classList.toggle('is-host', e.target.value === 'host');
    document.getElementById('guide-title').textContent = e.target.value === 'host' ? 'Share your room' : 'Find your room';
    document.getElementById('host-visual').hidden = e.target.value !== 'host';
    showHostView(e.target.value === 'host');
  });
  const chips = [...document.querySelectorAll('#home-place-chips .chip')];
  const mark = () => chips.forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.place === form.place.value)));
  chips.forEach((chip) => chip.addEventListener('click', () => {
    form.place.value = chip.dataset.place;
    form.place.removeAttribute('aria-invalid');
    document.getElementById('home-place-error').hidden = true;
    mark();
  }));
  form.place.addEventListener('input', mark);
  mark();
  // The rent a host types waits for host.html and the wizard's price step (a number only).
  const price = document.getElementById('home-host-price');
  price.addEventListener('input', () => {
    price.value = price.value.replace(/\D/g, '');
    hostVisual(parseHostPrice(price.value));
  });
  document.getElementById('guide-host-go').addEventListener('click', (e) => {
    writeHostPrice(parseHostPrice(price.value));
    // With the host sections on the home, the calculator is right below: go there, same rent.
    const calc = document.getElementById('host-calc');
    if (!calc || !document.querySelector('main').classList.contains('is-host')) return;
    e.preventDefault();
    const hostPrice = document.querySelector('#host-form [name=price]');
    if (parseHostPrice(price.value) != null) {
      hostPrice.value = price.value;
      hostPrice.dispatchEvent(new Event('input', { bubbles: true }));
    }
    calc.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
}

// "I have a room" turns the rest of the home into the host landing (Maxi, 13 Dec 2026). The sections
// are read once from host.html, so the two never drift apart; its h1 becomes an h2 here (the home
// keeps one h1). If host.html can't be read, the home stays as it is and the button still goes there.
let hostView = null;
async function loadHostView() {
  const response = await fetch('host.html', { credentials: 'same-origin' });
  if (!response.ok) throw new Error(`host.html ${response.status}`);
  const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
  const sections = [...doc.querySelectorAll('main > section')];
  for (const h1 of doc.querySelectorAll('main h1')) {
    const h2 = doc.createElement('h2');
    h2.className = 'host-view-title';
    h2.append(...h1.childNodes);
    h1.replaceWith(h2);
  }
  const view = document.getElementById('host-view');
  view.replaceChildren(...sections.map((section) => document.adoptNode(section)));
  initHostLanding();
}

async function showHostView(on) {
  const main = document.querySelector('main');
  if (on) {
    hostView ??= loadHostView().catch((error) => { hostView = null; throw error; });
    try { await hostView; } catch { return; }
  }
  // The choice may have changed while host.html was loading.
  const isHost = document.querySelector('#home-search [name=who]:checked')?.value === 'host';
  main.classList.toggle('is-host', isHost);
  // The header's amber pill points to the other way in (Maxi, 14 Dec 2026): "Find a room" brings
  // back the rooms, like the hosts' page header does.
  const pill = document.getElementById('nav-hosts');
  pill.textContent = isHost ? 'Find a room' : 'For hosts';
  pill.href = isHost ? './' : 'host.html';
}

function initNavPill() {
  document.getElementById('nav-hosts').addEventListener('click', (e) => {
    if (!document.querySelector('main').classList.contains('is-host')) return;
    e.preventDefault();
    const seek = document.querySelector('#home-search [name=who][value=seek]');
    seek.checked = true;
    seek.dispatchEvent(new Event('change', { bubbles: true }));
    window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
}

// The host picture: the year at the rent they typed, or at the placeholder's $300 marked "Example"
// (BR-TRU-006: never a market figure of our own).
const EXAMPLE_HOST_PRICE = 300;
function hostVisual(typed) {
  const price = typed ?? EXAMPLE_HOST_PRICE;
  document.getElementById('host-visual-big').textContent = formatMoney(price * WEEKS_PER_YEAR);
  document.getElementById('host-visual-unit').textContent = `a year at ${formatMoney(price)} a week`;
  document.getElementById('host-visual-tag').hidden = typed != null;
}

// UC-001 step 3 and UC-002: the roster sits next to the place and dates. It is kept where the
// results page reads it: the person's saved roster (P-05) or, for a visitor, this tab (BR-ROS-006).
async function initRosterField(today) {
  const summary = document.getElementById('home-roster-summary');
  const button = document.getElementById('home-roster-btn');
  const box = document.getElementById('home-roster-chips');
  let user = (await getSessionUser()).data;
  let roster = null;
  // BR-ROS-002: the usual rosters as chips; "Other" for any days on and off. A chip opens the
  // roster sheet on that pattern, to pick when the swing starts.
  const patternOf = (r) => (r ? ROSTER_PATTERNS.find((p) => p.daysOn === r.daysOn && p.daysOff === r.daysOff)?.label ?? 'Other' : null);
  const chips = [...ROSTER_PATTERNS.map((p) => p.label), 'Other'].map((label) => el('button', {
    type: 'button', class: 'chip', 'aria-pressed': 'false', 'aria-label': label === 'Other' ? 'Other roster' : `${label} roster`,
    onclick: () => {
      const preset = ROSTER_PATTERNS.find((p) => p.label === label);
      const start = patternOf(roster) === label ? roster : preset ? { daysOn: preset.daysOn, daysOff: preset.daysOff } : { daysOn: '', daysOff: '' };
      openRosterPicker({ roster: start, today, onSave: save });
    },
  }, label));
  box.replaceChildren(...chips);
  const render = () => {
    const current = patternOf(roster);
    chips.forEach((c) => c.setAttribute('aria-pressed', String(c.textContent === current)));
    summary.textContent = roster ? `${rosterSummaryText(roster, today)} · Edit` : '';
    button.hidden = !roster;
  };
  const load = async () => {
    roster = user ? (await getOwnRoster(user.id)).data : readVisitorRoster();
    render();
  };
  const save = async (next) => {
    if (user) {
      const { error } = next ? await saveOwnRoster(user.id, next) : await deleteOwnRoster(user.id);
      if (error) return { error };
    } else if (next) {
      writeVisitorRoster(next);
    } else {
      clearVisitorRoster();
    }
    // AC-002-5: with a roster saved, the results page no longer shows the first visit strip.
    if (next) { try { localStorage.setItem(FIRST_VISIT_KEY, '1'); } catch { /* storage off */ } }
    roster = next;
    render();
    return {};
  };
  await load();
  onAuthChange((event, who) => {
    if (event === 'SIGNED_IN' && who?.id !== user?.id) { user = who; load(); }
    if (event === 'SIGNED_OUT' && user) { user = null; load(); }
  });
  button.addEventListener('click', () => openRosterPicker({ roster, today, onSave: save }));
}

function homeCard(db, item, search) {
  const noPhoto = () => el('span', { class: 'small' }, 'No photo yet');
  const photo = el('div', { class: 'result-photo' }, noPhoto());
  if (item.cover_path) {
    const img = el('img', { src: db.storage.from('listing-photos').getPublicUrl(item.cover_path).data.publicUrl, alt: '', loading: 'lazy' });
    img.addEventListener('error', () => photo.replaceChildren(noPhoto()));
    photo.replaceChildren(img);
  }
  return el('a', { class: 'home-card', href: `listing.html?id=${encodeURIComponent(item.id)}&${search}`, 'data-id': item.id },
    photo,
    el('div', { class: 'result-body stack-tight' },
      el('h3', { class: 'result-title' }, item.title),
      el('span', { class: 'small text-2' }, `${item.suburb_name}, ${item.state}`),
      el('span', { class: 'small' }, [PLACE_TYPE_LABELS[item.place_type], BATHROOM_LABELS[item.bathroom], item.bills_included ? 'Bills included' : null].filter(Boolean).join(' · ')),
      el('span', { class: 'home-card-price' }, el('strong', {}, `$${item.weekly_price}`), el('span', { class: 'small text-2' }, ' / week'))));
}

// The hero shows the newest real home with a photo and links to it (BR-TRU-006: real inventory
// only, never a stock photo). Without one the copy takes the full width.
// While the homes load, the frame is already there (a sand placeholder), so the hero never jumps
// from one column to two when the photo arrives.
function heroPhotoPlaceholder() {
  const link = document.getElementById('hero-photo');
  link.hidden = false;
  link.classList.add('is-loading');
  link.closest('.hero-grid').classList.add('with-photo');
}

function noHeroPhoto() {
  const link = document.getElementById('hero-photo');
  link.hidden = true;
  link.closest('.hero-grid').classList.remove('with-photo');
}

function heroPhoto(db, item, search) {
  if (!item) return noHeroPhoto();
  const link = document.getElementById('hero-photo');
  const img = document.getElementById('hero-photo-img');
  img.addEventListener('error', noHeroPhoto);
  img.addEventListener('load', () => link.classList.remove('is-loading'), { once: true });
  img.src = db.storage.from('listing-photos').getPublicUrl(item.cover_path).data.publicUrl;
  img.alt = item.title;
  link.href = `listing.html?id=${encodeURIComponent(item.id)}&${search}`;
  document.getElementById('hero-photo-title').textContent = item.title;
  document.getElementById('hero-photo-line').textContent = `${item.suburb_name}, ${item.state} · $${item.weekly_price} / week`;
  link.hidden = false;
  link.closest('.hero-grid').classList.add('with-photo');
}

// Newest first, like a search without dates or roster (BR-FIT-006). Hidden when there are none.
async function loadHomes(db) {
  const place = await getPlace(FEATURED_PLACE_ID);
  if (!place) return noHeroPhoto();
  const radiusKm = chosenRadius(50, place);
  const { data, error } = await db.rpc('search_listings', { p_lat: place.lat, p_lng: place.lng, p_radius_km: radiusKm });
  if (error || !data?.length) return noHeroPhoto();
  const search = searchParamsFor({ placeId: place.id, radiusKm });
  const newest = [...data].sort((a, b) => String(b.published_at).localeCompare(String(a.published_at))).slice(0, FEATURED_COUNT);
  document.getElementById('homes-all').href = `search.html?${search}`;
  document.getElementById('home-cards').replaceChildren(...newest.map((item) => homeCard(db, item, search)));
  heroPhoto(db, newest.find((item) => item.cover_path), search);
  document.getElementById('homes').hidden = false;
}

// The first time someone opens the home, a two-step tour over the two ways in (Maxi, 3 Dec 2026;
// DEC-016 like the results page and the wizard): one for people who need a room, one for hosts.
// Skipping or finishing it ends it for good in this browser. It waits for the homes, so the hero
// has its final layout and the ring stays on the button.
function homeTour() {
  try { if (localStorage.getItem(HOME_TOUR_KEY) === '1') return; } catch { return; }
  startTour({
    id: 'home-tour',
    label: 'Two ways to use SwingMate',
    finishLabel: 'Got it',
    onDone: () => { try { localStorage.setItem(HOME_TOUR_KEY, '1'); } catch { /* storage off */ } },
    steps: [
      { target: '#home-search .btn-cta', title: 'Need a room?', text: 'Search a suburb, add your dates or your roster, and see homes that are free on the nights you’re in town.' },
      { target: '#host-door', title: 'Have a room?', text: 'Earn from the nights you’re away on site. See what they’re worth, then list your place in five short steps.' },
    ],
  });
}

async function initProduct() {
  const db = await getClient();
  if (!db) return;
  initSearch(todayInPerth());
  heroPhotoPlaceholder();
  try { await loadHomes(db); } finally { homeTour(); }
}

// Sections fade up into view as they arrive.
function initMotion() {
  reveal(document.querySelectorAll('main > section:not(.hero)'), (section) => {
    if (section.id === 'opposite') section.querySelectorAll('.swing-cells').forEach(playCells);
  });
}

// The buttons that call for attention pulse once they are on screen, not while out of view.
function initCtaPulse() {
  const buttons = document.querySelectorAll('.cta-wait');
  if (!('IntersectionObserver' in window)) return buttons.forEach((b) => b.classList.add('cta-on'));
  const seen = new IntersectionObserver((entries) => entries.forEach((entry) => {
    if (!entry.isIntersecting) return;
    entry.target.classList.add('cta-on');
    seen.unobserve(entry.target);
  }), { threshold: 0.6 });
  buttons.forEach((b) => seen.observe(b));
}

// Two opposite swings and the room between them, played with: move your swing a day at a time and
// the fit says what it costs (BR-FIT-001, BR-FIT-002). Works without the database too.
function initSwingDemo() {
  swingPlayer(document.getElementById('home-swing'), { today: todayInPerth(), days: 14 });
}

initSwingDemo();
initCtaPulse();

initMotion();
initTracking();
initProduct();
initAnalytics();
initAccountMenu(document.getElementById('account'));

// Results (UC-001). Texts and layout from the prototype's results screen (frontend-migration.md).
// The database returns active listings in the radius with their nights (search_listings); the fit,
// the filters and the order run here with core/ (DEC-104).
import { getClient } from '../db.js';
import { initEvents, trackEvent } from '../events.js';
import { el, emptyState as statePanel, skeletonResults } from '../ui/dom.js';
import { setBusy } from '../ui/busy.js';
import { startTour } from '../ui/tour.js';
import { attachDateRange } from '../ui/date-range.js';
import { initAccountMenu } from '../ui/account-menu.js';
import { openRosterPicker } from '../ui/roster-picker.js';
import { loadSaved, saveButton } from '../ui/save-button.js';
import { alertBox, resumePendingAlert } from '../ui/alert-button.js';
import { attachSuburbList, getPlace, resolveSuburb } from '../suburbs.js';
import { deleteOwnRoster, getOwnRoster, getSessionUser, onAuthChange, saveOwnRoster } from '../session.js';
import { clearVisitorRoster, readVisitorRoster, writeVisitorRoster } from '../visitor-roster.js';
import { addDays, todayIn } from '../../core/dates.js';
import { needFor } from '../../core/fit.js';
import { rosterLabel, rosterSummaryText } from '../../core/roster.js';
import { rangeText } from '../../core/date-range.js';
import {
  TEXTS, cardTexts, cardWeeks, chosenRadius, defaultFilters, radiusOptions, readSearchParams,
  resultsHeading, resultsView, searchIssues, searchParamsFor, searchStart, widerRadius, withFit,
} from '../../core/search.js';

const FIRST_VISIT_KEY = 'swingmate.firstVisitDone'; // AC-002-5: a flag, no personal data
const DEFAULT_ZONE = 'Australia/Perth'; // BR-AVL-005 until a place is chosen

const form = document.getElementById('search-form');
// One calendar for check-in and check-out (Maxi, 9 Dec 2026); limits set in init().
const dates = attachDateRange(document.getElementById('search-dates'), { title: 'Your dates' });
const results = document.getElementById('results');
const filtersBox = document.getElementById('filters');
const known = attachSuburbList(form.place, document.getElementById('place-list'));

const state = {
  place: null,
  radiusKm: null,
  checkIn: null,
  checkOut: null,
  roster: null,
  user: null,
  rows: null,
  start: null,
  need: null,
  filters: defaultFilters(),
};

const today = () => todayIn(state.place?.timezone ?? DEFAULT_ZONE);

// ---------------------------------------------------------------------------------------------
// First visit strip (DEC-016, AC-002-5)
// ---------------------------------------------------------------------------------------------

let tour = null;

function firstVisitDone() {
  try { localStorage.setItem(FIRST_VISIT_KEY, '1'); } catch { /* storage off: it shows again */ }
  const open = tour;
  tour = null;
  open?.close('done');
}

// The first visit is a short tour over the real page: a window next to each part, in order
// (DEC-016, UC-002 A0). Skipping, finishing or saving a roster ends it for good (AC-002-5).
function startFirstVisit(pickRoster) {
  let done = false;
  try { done = localStorage.getItem(FIRST_VISIT_KEY) === '1'; } catch { /* storage off */ }
  if (done || tour) return;
  unfoldSearch(); // the tour points at the bar's fields
  tour = startTour({
    id: 'first-visit',
    label: 'How SwingMate works',
    finishLabel: 'Start searching',
    onDone: (reason) => {
      tour = null;
      try { localStorage.setItem(FIRST_VISIT_KEY, '1'); } catch { /* storage off */ }
      if (reason === 'finish') form.place.focus();
    },
    steps: [
      { target: '#search-form .search-place', title: 'Where do you need a room?', text: 'Type a suburb or city. Add your dates if you know them.' },
      { target: '#roster-btn', title: 'Add your roster', text: 'Pick your swing once. We work out the nights you sleep in town, including the night you fly home.',
        actions: () => [el('button', { type: 'button', class: 'btn btn-secondary btn-sm', id: 'first-visit-roster', onclick: () => { firstVisitDone(); pickRoster(); } }, 'Add my roster')] },
      { target: '.result-card .card-weeks', title: 'See who fits', text: 'Every home shows the nights it’s free. With your roster or dates, Great fits come first and homes that don’t fit never show.' },
      { target: '.result-card .result-actions a.btn-secondary', title: 'Message the host', text: 'Open a home and ask about it in SwingMate. You only need an account when you send.' },
    ],
  });
}

// ---------------------------------------------------------------------------------------------
// Search bar
// ---------------------------------------------------------------------------------------------

function fillRadius() {
  const select = form.radius;
  const km = chosenRadius(state.radiusKm, state.place);
  select.replaceChildren(...radiusOptions(state.place).map((r) => new Option(`${r} km`, String(r), false, r === km)));
}

function renderRosterButton() {
  document.getElementById('roster-summary').textContent = state.roster ? `${rosterSummaryText(state.roster, today())} · Edit` : 'Add my roster';
  if (!document.getElementById('search-summary').hidden) foldSearch(); // the folded line says the new roster
}

function showError(id, text) {
  const node = document.getElementById(id);
  node.textContent = text ?? '';
  node.hidden = !text;
}

function renderDatesHint() {
  const hint = document.getElementById('dates-hint');
  const dated = Boolean(state.checkIn && state.checkOut);
  document.getElementById('clear-dates').hidden = !dated;
  if (dated && state.need?.capped) {
    hint.textContent = TEXTS.capped(state.need.totalNights);
  } else if (dated && state.roster) {
    hint.textContent = 'Your dates are used for this search instead of your roster.';
  } else {
    hint.textContent = '';
  }
  hint.hidden = !hint.textContent;
}

async function storeRoster(roster) {
  if (state.user) {
    const { error } = roster ? await saveOwnRoster(state.user.id, roster) : await deleteOwnRoster(state.user.id);
    if (error) return { error };
  } else if (roster) {
    writeVisitorRoster(roster);
  } else {
    clearVisitorRoster();
  }
  state.roster = roster;
  if (roster) firstVisitDone(); // AC-002-5
  renderRosterButton();
  if (state.rows) recompute();
  return {};
}

// A tap on Search homes keeps the button busy until the results are drawn (the place lookup comes
// before the skeleton); filters and the radius search again without it.
async function submit(e) {
  e?.preventDefault();
  const button = document.getElementById('search-submit');
  button?.classList.remove('btn-cta');
  const pressed = e?.type === 'submit' ? button : null;
  setBusy(pressed, true);
  try {
    await runSearch();
  } finally {
    setBusy(pressed, false);
  }
}

// Phones only, and only for a real search (not the preloaded list): the bar folds into one line
// that says what was searched, so the first home shows on the first screen.
const PHONE = matchMedia('(max-width: 767px)');

function foldSearch() {
  const summary = document.getElementById('search-summary');
  // A note about the search (dates win over the roster) stays in view: the bar stays open then.
  if (!PHONE.matches || state.featured || !state.place || !state.rows || tour || !document.getElementById('dates-hint').hidden) return unfoldSearch();
  document.getElementById('search-summary-place').textContent = `${state.place.label} · ${state.radiusKm} km`;
  const range = state.checkIn && state.checkOut ? rangeText({ start: state.checkIn, end: state.checkOut }) : null;
  document.getElementById('search-summary-when').textContent = [range ?? 'Any dates', state.roster ? rosterLabel(state.roster) : null].filter(Boolean).join(' · ');
  form.classList.add('is-folded');
  summary.hidden = false;
}

function unfoldSearch() {
  form.classList.remove('is-folded');
  document.getElementById('search-summary').hidden = true;
}

async function runSearch() {
  const label = form.place.value;
  const placeId = label ? await resolveSuburb(label, known) : null;
  const checkIn = form.checkIn.value || null;
  const checkOut = form.checkOut.value || null;
  const issues = searchIssues({ placeId, checkIn, checkOut }, today());
  form.place.setAttribute('aria-invalid', String(issues.includes('place')));
  dates.setInvalid(issues.includes('checkIn') || issues.includes('checkOut'));
  showError('place-error', issues.includes('place') ? TEXTS.chooseLocation : '');
  showError('dates-error', issues.includes('checkIn') ? TEXTS.checkIn : issues.includes('checkOut') ? TEXTS.checkOut : '');
  if (issues.length) return; // UC-001 E1/E2: no search

  if (placeId !== state.place?.id) {
    state.place = await getPlace(placeId);
    state.radiusKm = null;
    fillRadius();
  }
  state.featured = false;
  state.radiusKm = chosenRadius(Number(form.radius.value), state.place);
  state.checkIn = checkIn;
  state.checkOut = checkOut;
  history.replaceState(null, '', `?${searchParamsFor({ placeId, radiusKm: state.radiusKm, checkIn, checkOut })}`);
  await load();
  foldSearch();
}

// ---------------------------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------------------------

// Before the first search: say what to do instead of leaving an empty page under the form.
function startState() {
  const box = statePanel({
    id: 'search-start',
    title: 'Where do you need a room?',
    text: 'Type a suburb or city above. Add your dates or your roster to see only the homes that are free when you’re in town.',
    actions: [el('a', { class: 'btn-text', href: 'find.html' }, 'Work a roster? Find your match step by step')],
  });
  box.classList.add('start-state');
  return box;
}

// Before the first search the page is never empty: the newest homes around the pilot city, newest
// first and without a fit (BR-FIT-006), with the place left blank for the person to type. Only
// real homes from the base (BR-TRU-006); with none, the start panel says what to do.
const FEATURED_PLACE_ID = 51230; // Perth (INT-006)

async function showFeatured() {
  state.place = await getPlace(FEATURED_PLACE_ID);
  if (!state.place) { fillRadius(); return results.replaceChildren(startState()); }
  state.radiusKm = chosenRadius(50, state.place);
  fillRadius();
  state.featured = true;
  await load();
  if (!state.rows?.length) { state.featured = false; state.place = null; state.items = null; filtersBox.hidden = true; fillRadius(); results.replaceChildren(startState()); }
}

async function load() {
  const db = await getClient();
  state.start = searchStart(state, today());
  results.replaceChildren(skeletonResults());
  const { data, error } = await db.rpc('search_listings', {
    p_lat: state.place.lat, p_lng: state.place.lng, p_radius_km: state.radiusKm, p_start: state.start,
  });
  if (error) {
    // UC-001 E3: keep what was typed and offer to retry.
    state.rows = null;
    filtersBox.hidden = true;
    results.replaceChildren(el('div', { class: 'card stack empty-state', id: 'load-error' },
      el('p', {}, TEXTS.loadError),
      el('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: load }, 'Try again')));
    return;
  }
  state.rows = data ?? [];
  recompute();
  if (!state.featured) trackSearch(); // the preloaded list is not a search (BR-ANL-001)
}

// BR-ANL-001 search_performed: how many homes of each fit came back, never the place typed.
function trackSearch() {
  const n = (fitClass) => state.items.filter((i) => i.fitClass === fitClass).length;
  trackEvent('search_performed', {
    has_dates: Boolean(state.checkIn && state.checkOut),
    has_roster: Boolean(state.roster),
    radius_km: state.radiusKm,
    n_full: n('full'), n_strong: n('strong'), n_partial: n('partial'), n_poor: n('poor'),
    state: state.place.state,
  });
}

function showNear(view) {
  trackEvent('near_matches_opened', { n_partial: view.nearHidden });
  writeFilters({ ...state.filters, near: true });
}

function recompute() {
  state.start = searchStart(state, today());
  // The preloaded list shows every home, without a fit, even with a roster in hand (BR-FIT-006).
  state.need = needFor(state.featured ? {} : { checkIn: state.checkIn, checkOut: state.checkOut, roster: state.roster }, today());
  state.items = state.rows.map((row) => withFit(row, state.need, state.start));
  renderDatesHint();
  renderResults();
}

function readFilters() {
  const f = filtersBox;
  state.filters = {
    great: f.querySelector('[name=great]').checked,
    good: f.querySelector('[name=good]').checked,
    near: f.querySelector('[name=near]').checked,
    placeTypes: ['private_room', 'entire_place'].filter((t) => f.querySelector(`[name=${t}]`).checked),
    maxPrice: f.querySelector('[name=maxPrice]').value ? Number(f.querySelector('[name=maxPrice]').value) : null,
  };
  renderResults();
}

function writeFilters(filters) {
  const f = filtersBox;
  state.filters = filters;
  f.querySelector('[name=great]').checked = filters.great;
  f.querySelector('[name=good]').checked = filters.good;
  f.querySelector('[name=near]').checked = filters.near;
  for (const t of ['private_room', 'entire_place']) f.querySelector(`[name=${t}]`).checked = filters.placeTypes.includes(t);
  f.querySelector('[name=maxPrice]').value = filters.maxPrice == null ? '' : String(filters.maxPrice);
  renderResults();
}

function legend(hasFit) {
  return el('div', { class: 'legend', 'aria-label': 'Legend' },
    el('span', {}, el('span', { class: 'swatch free', 'aria-hidden': 'true' }), 'Available'),
    el('span', {}, el('span', { class: 'swatch off', 'aria-hidden': 'true' }), 'Unavailable'),
    hasFit && el('span', {}, el('span', { class: 'swatch need', 'aria-hidden': 'true' }), state.need.byDates ? 'Your dates' : 'Your R&R'));
}

function photo(item) {
  const box = el('div', { class: 'result-photo' });
  if (!item.cover_path) {
    box.append(el('span', { class: 'small' }, 'No photo yet'));
    return box;
  }
  getClient().then((db) => {
    const img = el('img', { src: db.storage.from('listing-photos').getPublicUrl(item.cover_path).data.publicUrl, alt: item.title, loading: 'lazy' });
    img.addEventListener('error', () => box.replaceChildren(el('span', { class: 'small' }, 'No photo yet')));
    box.replaceChildren(img);
  });
  return box;
}

// The detail opens with the same search, so its fit matches the card and "Back to search"
// returns to this list (UC-003).
function listingHref(item) {
  const search = searchParamsFor({ placeId: state.place.id, radiusKm: state.radiusKm, checkIn: state.checkIn, checkOut: state.checkOut });
  return `listing.html?id=${encodeURIComponent(item.id)}&${search}`;
}

function card(item) {
  const t = cardTexts(item, state.need);
  const weeks = cardWeeks(item, state.need, state.start);
  return el('article', { class: 'result-card', 'data-id': item.id, 'data-fit': item.fitClass ?? 'none' },
    photo(item),
    el('div', { class: 'result-body stack-tight' },
      el('div', { class: 'result-top' },
        el('div', { class: 'stack-tight' },
          el('h2', { class: 'result-title' }, item.title),
          el('span', { class: 'small text-2' }, t.where),
          el('span', { class: 'small' }, [t.type, t.bathroom, item.bills_included ? 'Bills included' : null].filter(Boolean).join(' · '))),
        el('div', { class: 'result-price' },
          el('strong', {}, t.price), el('span', { class: 'small text-2' }, ' / week'),
          t.fitLabel && el('span', { class: `fit-badge ${item.fitClass}` }, t.fitLabel))),
      el('div', { class: 'weeks card-weeks', role: 'table', 'aria-label': `Availability for the next ${weeks.length} weeks` },
        weeks.map((w) => el('div', { class: 'week', role: 'row' },
          el('span', { class: 'week-label', role: 'rowheader' }, w.label),
          w.cells.map((c) => el('span', {
            class: `night ${c.free ? 'free' : 'off'}${c.need ? ' need' : ''}`, role: 'cell', title: c.title, 'aria-label': c.title,
          }))))),
      el('div', { class: 'result-bottom' },
        el('span', { class: 'small' }, t.line),
        el('div', { class: 'cta-row result-actions' },
          saveButton(item.id), // UC-005
          el('a', { class: 'btn btn-secondary btn-sm', href: listingHref(item) }, 'View home')))));
}

// UC-006: what "Create an alert" saves, read when it is tapped.
const currentSearch = () => ({
  placeId: state.place?.id ?? null, radiusKm: state.radiusKm, checkIn: state.checkIn, checkOut: state.checkOut,
  roster: state.roster, filters: state.filters, user: state.user,
});

function emptyState(view) {
  const place = state.place.label;
  const wider = widerRadius(state.radiusKm, state.place);
  // BR-SRC-005: near matches, a wider radius, alerts, "List your place", in that order.
  const outs = [
    view.nearHidden > 0 && el('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => showNear(view) }, 'Show near matches'),
    wider && el('button', { type: 'button', class: 'btn btn-secondary btn-sm', id: 'widen', onclick: () => { form.radius.value = String(wider); submit(); } }, TEXTS.widen(wider)),
  ];
  if (view.state === 'filtered-empty') {
    return el('div', { class: 'card stack empty-state', id: 'filtered-empty' },
      el('h1', {}, TEXTS.filteredEmptyTitle),
      el('p', {}, TEXTS.filteredEmptyBody(place)),
      el('div', { class: 'cta-row' },
        view.nearHidden > 0 && outs[0],
        el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => writeFilters(defaultFilters()) }, 'Clear filters')));
  }
  return el('div', { class: 'card stack empty-state', id: 'no-results' },
    el('h1', {}, view.state === 'none' ? TEXTS.noResultsTitle(place) : TEXTS.noFitTitle(place)),
    el('div', { class: 'cta-row' }, outs),
    alertBox(currentSearch),
    el('p', { class: 'small' }, el('a', { href: 'list.html' }, TEXTS.listYourPlace(place))));
}

function renderResults() {
  if (!state.items) return;
  const view = resultsView(state.items, state.filters);
  filtersBox.hidden = view.state === 'none';
  document.getElementById('fit-filters').hidden = !view.hasFit;
  document.getElementById('fit-filters-off').hidden = view.hasFit;

  if (view.state !== 'results') {
    results.replaceChildren(emptyState(view));
    return;
  }
  // filter(Boolean): replaceChildren would print "false" for a part that doesn't show.
  results.replaceChildren(...[
    el('div', { class: 'results-head' },
      el('div', {},
        el('h1', { id: 'results-heading' }, state.featured ? `Homes around ${state.place.label}` : resultsHeading(view.shown.length, state.place.label, view.hasFit ? (state.need?.byDates ? 'dates' : 'roster') : null)),
        el('span', { class: 'small text-2' }, state.featured ? 'Type where you need a room above, and add your dates or roster to see who fits.' : view.hasFit ? TEXTS.sortNote : TEXTS.sortNoteNoFit)),
      legend(view.hasFit)),
    el('div', { class: 'stack' }, view.shown.map(card)),
    view.nearHidden > 0 && el('button', { type: 'button', class: 'btn btn-secondary btn-sm', id: 'show-near', onclick: () => showNear(view) },
      `Show near matches (${view.nearHidden})`),
    view.hasFit && view.poorCount > 0 && el('p', { class: 'small text-2' }, TEXTS.poorNote),
    !state.featured && alertBox(currentSearch),
  ].filter(Boolean));
}

// ---------------------------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------------------------

async function init() {
  const db = await getClient();
  initAccountMenu(document.getElementById('account'));
  if (db) initEvents('search');
  if (!db) {
    form.hidden = true;
    results.replaceChildren(el('p', { class: 'lead' }, 'Search opens with the pilot. ', el('a', { href: './' }, 'Back to SwingMate')));
    return;
  }

  const { data: user } = await getSessionUser();
  state.user = user;
  loadSaved(user); // UC-005: the hearts of this person's saved homes
  onAuthChange((event, who) => {
    if (event === 'SIGNED_IN' && who?.id !== state.user?.id) { state.user = who; loadSaved(who); }
    if (event === 'SIGNED_OUT' && state.user) { state.user = null; loadSaved(null); }
  });
  state.roster = user ? (await getOwnRoster(user.id)).data : readVisitorRoster();
  renderRosterButton();

  const t = today();
  // BR-SRC-001: check-in from today up to 12 months ahead.
  dates.setLimits({ min: t, max: addDays(t, 365) });
  form.addEventListener('submit', submit);
  // "Search homes" calls for attention while the bar has changes not searched yet (Maxi, 2 Dec 2026).
  const dirty = (e) => { if (e.target !== form.radius) document.getElementById('search-submit').classList.add('btn-cta'); };
  form.addEventListener('input', dirty);
  form.addEventListener('change', dirty);
  form.radius.addEventListener('change', () => { if (state.place) submit(); });
  document.getElementById('clear-dates').addEventListener('click', () => { dates.set('', ''); submit(); });
  const pickRoster = () => openRosterPicker({ roster: state.roster, today: today(), onSave: storeRoster });
  document.getElementById('roster-btn').addEventListener('click', pickRoster);
  document.getElementById('search-summary').addEventListener('click', () => {
    unfoldSearch();
    form.place.focus();
  });
  filtersBox.addEventListener('change', readFilters);
  // Filters start open beside the list on wide screens and folded above it on phones.
  filtersBox.open = matchMedia('(min-width: 1024px)').matches;

  const params = readSearchParams(new URLSearchParams(location.search));
  results.replaceChildren(skeletonResults());
  state.place = await getPlace(params.placeId);
  state.radiusKm = params.radiusKm;
  if (!state.place) {
    await showFeatured();
    return startFirstVisit(pickRoster); // UC-002 A0, once the list is there to point at
  }
  fillRadius();
  form.place.value = state.place.label;
  known.set(state.place.label, state.place.id);
  if (params.checkIn && params.checkOut) {
    dates.set(params.checkIn, params.checkOut);
  }
  await submit();
  startFirstVisit(pickRoster);
  await resumePendingAlert(currentSearch); // UC-006 after a Google sign-in
}

init();

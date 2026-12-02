// Listing detail (UC-003). Layout and texts from the prototype's detail screen (frontend-migration.md).
// get_listing returns the public listing with its nights; the fit, the reasons and the 12-week
// calendar come from one calculation in core/ (BR-FIT-005, AC-003-3).
import { beforeYouAgree } from '../ui/before-you-agree.js';
import { initEvents, trackEvent } from '../events.js';
import { getClient } from '../db.js';
import { el } from '../ui/dom.js';
import { initAccountMenu } from '../ui/account-menu.js';
import { openRosterPicker } from '../ui/roster-picker.js';
import { about, calendar, gallery, locationSection } from '../ui/listing-detail.js';
import { openAuthSheet } from '../ui/auth-sheet.js';
import { openPhoneSheet } from '../ui/phone-verify.js';
import { openReportSheet } from '../ui/report-sheet.js';
import { openPassSheet } from '../ui/pass-sheet.js';
import { PASS_TEXTS, formatPassEnd, returnState } from '../../core/billing.js';
import { loadSaved, saveButton } from '../ui/save-button.js';
import { REPORT_TEXTS } from '../../core/moderation.js';
import {
  deleteOwnRoster, getOwnProfile, getOwnRoster, getSessionUser, onAuthChange, photoUrl, profileComplete, saveOwnRoster,
} from '../session.js';
import { clearVisitorRoster, readVisitorRoster, writeVisitorRoster } from '../visitor-roster.js';
import { clearDraft, readDraft, writeDraft } from '../message-draft.js';
import { mondayOf, todayIn } from '../../core/dates.js';
import { needFor } from '../../core/fit.js';
import { TEXTS as LISTING_TEXTS } from '../../core/listing.js';
import { PHONE_TEXTS } from '../../core/phone.js';
import { readSearchParams, searchParamsFor } from '../../core/search.js';
import { TEXTS, detailView, matchStrip, priceLine, subtitle } from '../../core/detail.js';
import {
  BOX_TEXTS, MESSAGE_MAX, TEXTS as MSG_TEXTS, conflictText, datesLine, draftIssues, messagePlaceholder, refusalText, sendErrorText, showProfileNudge,
  unavailableNights,
} from '../../core/messaging.js';

const main = document.getElementById('listing-main');
const params = new URLSearchParams(location.search);
const listingId = params.get('id');
const dates = readSearchParams(params); // the stay carried from the results, if any

const state = { listing: null, roster: null, user: null };
// The message box (UC-004): what is written, and where the send stands.
// box.stage: 'edit' | 'sending' | 'sent' | 'closed' (the listing stopped taking messages, UC-004 E1).
// box.notice: a line about the message pass (UC-008 step 6); box.passPending: still confirming it.
const box = { draft: null, stage: 'edit', error: '', confirm: false, sent: null, notice: '', passPending: false };

function gone() {
  document.title = 'Home not available · SwingMate';
  main.replaceChildren(el('div', { class: 'card stack empty-state', id: 'gone' },
    el('h1', {}, LISTING_TEXTS.gone),
    el('div', { class: 'cta-row' }, el('a', { class: 'btn btn-primary btn-sm', href: 'search.html' }, TEXTS.searchAgain))));
}

function backLink(l) {
  // Back to the search it came from, or to the listing's suburb when opened from a link.
  const qs = searchParamsFor({ placeId: dates.placeId ?? l.suburb_id, radiusKm: dates.radiusKm, checkIn: dates.checkIn, checkOut: dates.checkOut });
  return el('a', { class: 'btn-text back-link', href: `search.html?${qs}` }, `‹ ${TEXTS.backToSearch}`);
}

function fitBlock(view, need) {
  const rosterBtn = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: editRoster }, state.roster ? 'Edit roster' : 'Add my roster');
  if (!view.fit.fitClass) {
    return el('section', { class: 'card stack-tight fit-block', 'aria-label': 'Fit' },
      el('span', {}, TEXTS.noFit), rosterBtn);
  }
  return el('section', { class: 'card stack-tight fit-block', 'aria-label': 'Fit', id: 'fit-block' },
    el('div', { class: 'row wrap-row' },
      view.fitLabel && el('span', { class: `fit-badge ${view.fit.fitClass}` }, view.fitLabel),
      el('strong', {}, need.byDates ? 'For your dates' : 'For your roster'),
      rosterBtn),
    el('ul', { class: 'reasons', id: 'fit-reasons' },
      view.reasons.map((r) => el('li', { class: `reason ${r.tone}` }, el('span', { 'aria-hidden': 'true' }, r.tone === 'good' ? '✓' : '!'), r.text))),
    matchFigure(view, need));
}

// V3 → V4: your nights against the room, in the brand's strips (amber in town, teal yours).
const MATCH_ROWS = [
  ['you', 'You', (d) => d.you, { home: 'in town', off: 'not needed' }],
  ['room', 'The room', (d) => d.room, { free: 'free', off: 'taken' }],
  ['yours', 'Yours', (d) => d.yours, { yours: 'yours', gap: 'not free', off: '' }],
];
function matchFigure(view, need) {
  const strip = matchStrip(view.weeks);
  if (!strip) return null;
  return el('figure', { class: 'match-strip', id: 'match-strip', 'aria-labelledby': 'match-strip-title' },
    el('figcaption', { class: 'micro', id: 'match-strip-title' }, need.byDates ? 'Your dates against the room' : 'Your swing against the room'),
    MATCH_ROWS.map(([key, name, kind, words]) => el('div', { class: `swing-row ${key}` },
      el('strong', { class: 'small' }, name),
      el('div', { class: 'swing-cells', role: 'list', 'aria-label': name },
        strip.map((d) => el('span', { class: `swing-cell m-${kind(d)}`, role: 'listitem', 'aria-label': `${d.day}${words[kind(d)] ? `: ${words[kind(d)]}` : ''}` }, String(d.day)))))),
    el('div', { class: 'legend' },
      el('span', {}, el('span', { class: 'swatch home', 'aria-hidden': 'true' }), 'You’re in town'),
      el('span', {}, el('span', { class: 'swatch free', 'aria-hidden': 'true' }), 'Yours'),
      strip.some((d) => d.yours === 'gap') && el('span', {}, el('span', { class: 'swatch gap', 'aria-hidden': 'true' }), 'Not free')));
}

// ---------------------------------------------------------------------------------------------
// Message box (UC-004, BR-MSG-002, BR-ACC-005)
// ---------------------------------------------------------------------------------------------

function listingToday() {
  return todayIn(state.listing.timezone ?? 'Australia/Perth');
}

function saveDraft(patch = {}) {
  box.draft = { ...box.draft, ...patch };
  writeDraft({ listingId, ...box.draft });
}

// AC-004-4: the taken nights of the chosen dates, against the same nights the calendar shows.
function conflictFor(draft) {
  if (draftIssues({ ...draft, text: 'x' }, listingToday()).length) return null;
  const l = state.listing;
  return conflictText(unavailableNights(draft, l.nights ?? '', l.start).length);
}

function sentBox(host) {
  const { draft, nudge } = box.sent;
  return el('section', { class: 'card stack message-box sent', id: 'message-box', 'aria-labelledby': 'message-title' },
    el('div', { class: 'row' },
      el('span', { class: 'sent-mark', 'aria-hidden': 'true' }, '✓'),
      el('h2', { id: 'message-title', tabindex: '-1' }, BOX_TEXTS.sent(host))),
    el('p', {}, el('span', { class: 'text-2' }, 'Your dates: '), el('strong', {}, datesLine(draft))),
    el('blockquote', { class: 'sent-text' }, draft.text.trim()),
    el('span', { class: 'small text-2' }, MSG_TEXTS.enquiry),
    el('a', { class: 'btn btn-secondary btn-sm', id: 'open-conversation', href: `messages.html?c=${encodeURIComponent(box.sent.conversationId)}` }, 'Open conversation'),
    nudge && el('div', { class: 'notice stack-tight', id: 'profile-nudge' },
      el('span', {}, MSG_TEXTS.nudge),
      el('a', { class: 'btn btn-secondary btn-sm', href: 'account.html' }, MSG_TEXTS.completeProfile)));
}

function messageBox(l) {
  const host = l.host.display_name;
  if (box.stage === 'sent') return sentBox(host);
  const today = listingToday();
  const draft = box.draft;
  const closed = box.stage === 'closed';
  const sending = box.stage === 'sending';

  const checkIn = el('input', { type: 'date', name: 'checkIn', min: today, value: draft.checkIn, disabled: closed });
  const checkOut = el('input', { type: 'date', name: 'checkOut', min: draft.checkIn || today, value: draft.checkOut, disabled: closed });
  const conflict = el('p', { class: 'notice warn', id: 'message-conflict', role: 'status' });
  const counter = el('span', { class: 'hint', id: 'message-count' });
  const text = el('textarea', {
    name: 'message', id: 'message-text', rows: '5', maxlength: String(MESSAGE_MAX), readonly: closed,
    'aria-describedby': 'message-count',
    placeholder: messagePlaceholder({ host, roster: state.roster, checkIn: draft.checkIn, checkOut: draft.checkOut }),
  });
  text.value = draft.text;

  const refresh = () => {
    const c = conflictFor(box.draft);
    conflict.textContent = c ?? '';
    conflict.hidden = !c;
    counter.textContent = `${box.draft.text.length.toLocaleString('en-AU')} / ${MESSAGE_MAX.toLocaleString('en-AU')}`;
  };
  checkIn.addEventListener('change', () => { saveDraft({ checkIn: checkIn.value }); checkOut.min = checkIn.value || today; refresh(); });
  checkOut.addEventListener('change', () => { saveDraft({ checkOut: checkOut.value }); refresh(); });
  text.addEventListener('input', () => {
    if (!box.draftTracked) {
      box.draftTracked = true;
      trackEvent('message_draft_started', { listing_id: listingId, logged_in: Boolean(state.user) });
    }
    saveDraft({ text: text.value });
    refresh();
  });
  refresh();

  return el('section', { class: 'card stack message-box', id: 'message-box', 'aria-labelledby': 'message-title' },
    el('h2', { id: 'message-title' }, BOX_TEXTS.heading(host)),
    el('fieldset', { class: 'field plain' }, el('legend', {}, 'Your dates'),
      el('div', { class: 'date-row' },
        el('label', { class: 'field' }, 'Move in', checkIn),
        el('label', { class: 'field' }, 'Move out', checkOut))),
    conflict,
    el('label', { class: 'field' }, 'Message', text, counter),
    box.notice && el('p', { class: 'notice', id: 'message-pass', role: 'status' }, box.notice,
      box.passPending && el('button', { type: 'button', class: 'btn-text', id: 'pass-check', onclick: () => waitForPass(3) }, PASS_TEXTS.checkAgain)),
    box.confirm && !box.error && el('p', { class: 'notice', id: 'message-confirm', role: 'status' }, MSG_TEXTS.confirm),
    el('p', { class: 'form-error', id: 'message-error', role: 'alert', hidden: !box.error }, box.error),
    !closed && el('button', { type: 'button', class: 'btn btn-primary btn-block', id: 'send-message', disabled: sending, onclick: send },
      sending ? 'Sending…' : (box.error ? 'Try again' : 'Send message')),
    !closed && el('span', { class: 'small text-2' }, BOX_TEXTS.sendHint(Boolean(state.user), host)));
}

async function renderBox(focus) {
  const current = document.getElementById('message-box');
  if (!current) return;
  current.replaceWith(messageBox(state.listing));
  if (focus) document.querySelector(focus)?.focus();
}

// After signing up or finishing the profile the draft is back, and one tap sends it (BR-ACC-005).
function signedIn(user) {
  state.user = user;
  box.confirm = true;
  box.error = '';
  renderBox('#send-message');
}

async function send() {
  trackEvent('send_message_clicked', { listing_id: listingId, logged_in: Boolean(state.user), dates_conflict: Boolean(conflictFor(box.draft)) });
  const today = listingToday();
  const issues = draftIssues(box.draft, today);
  if (issues.length) {
    box.error = MSG_TEXTS[issues[0]];
    return renderBox(issues[0] === 'empty' || issues[0] === 'tooLong' ? '#message-text' : 'input[name=checkIn]');
  }
  saveDraft({ pending: true });
  // AC-004-1: without an account, sign up here; the draft waits in the session (AC-004-2).
  if (!state.user) return openAuthSheet({ step: 'signup', source: 'message', onDone: signedIn });
  // AC-004-3: the minimum profile, asked in the same flow.
  const { data: profile } = await getOwnProfile(state.user.id);
  if (!profileComplete(profile)) return openAuthSheet({ step: 'profile', user: state.user, onDone: signedIn });

  box.stage = 'sending';
  box.error = '';
  await renderBox();
  const db = await getClient();
  const { data, error } = await db.rpc('start_conversation', {
    p_listing_id: listingId, p_body: box.draft.text, p_stay_from: box.draft.checkIn, p_stay_to: box.draft.checkOut,
  });
  if (error || !data) {
    // UC-004 E4: the message stays in the box with "Try again".
    box.stage = 'edit';
    box.error = sendErrorText(error);
    return renderBox('#send-message');
  }
  if (!data.ok) {
    if (data.reason === 'profile' && data.missing?.[0] !== 'emailVerified') {
      box.stage = 'edit';
      return openAuthSheet({ step: 'profile', user: state.user, onDone: signedIn });
    }
    // AC-004-6, AC-024-1: the host only takes verified phones. Verify here, then the same message
    // goes, without losing the text (UC-021, BR-TRU-004).
    if (data.reason === 'phone') {
      box.stage = 'edit';
      box.error = refusalText(data);
      await renderBox();
      return openPhoneSheet({
        host: state.listing.host.display_name,
        submitLabel: PHONE_TEXTS.verifyAndSend,
        onDone: (user) => {
          if (user) state.user = user;
          send();
        },
      });
    }
    // UC-008, BR-PAY-003: billing is on and this new conversation needs a pass. The draft stays.
    if (data.reason === 'pass') {
      box.stage = 'edit';
      box.error = '';
      await renderBox();
      const { data: status } = await db.rpc('billing_status');
      if (status) return openPassSheet({ status, listingId });
      box.error = PASS_TEXTS.unavailable;
      return renderBox('#send-message');
    }
    // UC-004 E1: the listing stopped taking messages; the text stays so it can be copied.
    box.stage = data.reason === 'inactive' || data.reason === 'owner' ? 'closed' : 'edit';
    box.error = refusalText(data);
    return renderBox(box.stage === 'closed' ? '#message-text' : '#send-message');
  }
  clearDraft();
  box.sent = {
    conversationId: data.conversation_id,
    draft: { ...box.draft },
    nudge: showProfileNudge({ photoPath: profile?.photo_path, bio: profile?.bio, phoneVerified: Boolean(state.user.phone_confirmed_at) }),
  };
  box.stage = 'sent';
  box.confirm = false;
  renderBox('#message-title');
}

async function hostBlock(view, l) {
  const url = await photoUrl(l.host.photo_path);
  const initial = (l.host.display_name ?? '?').trim().charAt(0).toUpperCase();
  return el('section', { class: 'card host-block', 'aria-label': 'Host', id: 'host-block' },
    url ? el('img', { class: 'avatar', src: url, alt: '', width: '56', height: '56' }) : el('span', { class: 'avatar', 'aria-hidden': 'true' }, initial),
    el('div', { class: 'stack-tight' },
      el('strong', {}, `Hosted by ${view.host.name}`),
      view.host.lines.map((line) => el('span', { class: line === 'Phone verified host' ? 'badge verified' : 'small text-2' }, line === 'Phone verified host' ? `✓ ${line}` : line))));
}

// UC-034: a visitor is asked to sign up first, then the sheet opens on the same page.
function reportListing() {
  const open = () => openReportSheet({ targetType: 'listing', targetId: state.listing.id });
  if (state.user) return open();
  return openAuthSheet({ step: 'signup', onDone: (user) => { state.user = user; open(); } });
}

async function render() {
  const l = state.listing;
  const db = await getClient();
  const today = todayIn(l.timezone ?? 'Australia/Perth');
  const need = needFor({ checkIn: dates.checkIn, checkOut: dates.checkOut, roster: state.roster }, today);
  const view = detailView(l, need);
  state.fitClass = view.fit.fitClass ?? null;
  document.title = `${l.title} · SwingMate`;

  // The message box opens the side column: the fit next to the title already answers "are my
  // nights free?", so the next step is writing to the host (UC-004).
  const side = [
    view.messageBox && messageBox(l), // BR-LST-008: never on the host's own listing
    calendar(view, need),
    view.editButton && el('a', { class: 'btn btn-primary btn-block', id: 'edit-listing', href: `list.html?id=${encodeURIComponent(l.id)}` }, TEXTS.editListing),
    await hostBlock(view, l),
    beforeYouAgree({ open: true }), // BR-TRU-008
    !view.editButton && el('button', { type: 'button', class: 'btn-text report-link', id: 'report-listing', onclick: reportListing }, REPORT_TEXTS.reportListing),
  ];
  // Title first, then the photos big under it, then the nights (V3: photos build trust, the
  // roster answer comes right after).
  main.replaceChildren(...[
    backLink(l),
    view.label && el('p', { class: 'status-label', id: 'status-label', role: 'status' }, view.label),
    el('div', { class: 'detail-head' },
      el('div', { class: 'stack-tight' },
        el('h1', { class: 'display-2' }, l.title), el('span', { class: 'text-2' }, subtitle(l))),
      el('div', { class: 'detail-price' }, el('strong', {}, `$${l.weekly_price}`), el('span', { class: 'small text-2' }, priceLine(l)),
        view.messageBox && el('a', { class: 'btn btn-primary detail-cta', id: 'detail-cta', href: '#message-box', onclick: goToBox }, BOX_TEXTS.heading(l.host.display_name)),
        !view.editButton && saveButton(l.id))), // UC-005, not on the host's own listing
    gallery(l, db),
    el('div', { class: 'detail-layout' },
      el('div', { class: 'stack' },
        fitBlock(view, need),
        about(view, l),
        locationSection(l)),
      el('aside', { class: 'stack' }, side)),
  ].filter(Boolean));
  messageBar(view, l);
}

// UC-008 step 6: back from Stripe. The pass appears when Stripe's webhook arrives, usually in a
// few seconds; the page asks for up to 30 s, then offers "Check again" (UC-008 E2).
async function waitForPass(tries = 15) {
  const db = await getClient();
  for (let i = 0; i < tries; i++) {
    const { data } = await db.rpc('billing_status');
    if (data?.pass_ends_at) {
      box.notice = PASS_TEXTS.active(formatPassEnd(data.pass_ends_at));
      box.passPending = false;
      box.error = '';
      box.confirm = Boolean(state.user && box.draft?.pending);
      return renderBox('#send-message');
    }
    if (i < tries - 1) await new Promise((r) => { setTimeout(r, 2000); });
  }
  box.notice = PASS_TEXTS.confirming;
  box.passPending = true;
  return renderBox();
}

async function passReturn() {
  const back = returnState(params.get('pass'));
  if (!back) return;
  const url = new URL(location.href);
  url.searchParams.delete('pass');
  history.replaceState(null, '', url);
  if (back === 'cancelled') { // UC-008 E1
    box.error = PASS_TEXTS.cancelled;
    return renderBox('#send-message');
  }
  box.notice = PASS_TEXTS.confirming;
  await renderBox();
  return waitForPass();
}

function goToBox(e) {
  e.preventDefault();
  document.getElementById('message-box')?.scrollIntoView({ block: 'start' });
  document.getElementById('message-text')?.focus({ preventScroll: true });
}

// On a phone the side column comes after the whole listing, so a bar at the bottom takes people to
// the message box. It hides while the box is on screen, and on wide screens (base.css).
let barObserver;
function messageBar(view, l) {
  const old = document.getElementById('message-bar');
  if (old) old.replaceWith();
  barObserver?.disconnect();
  if (!view.messageBox) return;
  const bar = el('div', { class: 'message-bar', id: 'message-bar' },
    el('div', { class: 'stack-tight' },
      el('strong', {}, `$${l.weekly_price}`, el('span', { class: 'small text-2' }, ' / week')),
      el('span', { class: 'small text-2' }, BOX_TEXTS.barHint(Boolean(state.user)))),
    el('a', { class: 'btn btn-primary', id: 'message-bar-cta', href: '#message-box', onclick: goToBox }, BOX_TEXTS.heading(l.host.display_name)));
  document.body.append(bar);
  document.body.classList.add('has-message-bar');
  const target = document.getElementById('message-box');
  if (target && 'IntersectionObserver' in window) {
    barObserver = new IntersectionObserver(([entry]) => { bar.hidden = entry.isIntersecting; });
    barObserver.observe(target);
  }
}

async function storeRoster(roster) {
  if (state.user) {
    const { error } = roster ? await saveOwnRoster(state.user.id, roster) : await deleteOwnRoster(state.user.id);
    if (error) return { error };
  } else if (roster) writeVisitorRoster(roster);
  else clearVisitorRoster();
  state.roster = roster;
  await render();
  return {};
}

function editRoster() {
  openRosterPicker({ roster: state.roster, today: todayIn(state.listing.timezone ?? 'Australia/Perth'), onSave: storeRoster });
}

async function init() {
  const db = await getClient();
  initAccountMenu(document.getElementById('account'));
  if (!db || !listingId) return gone();
  initEvents('listing');
  const { data: user } = await getSessionUser();
  state.user = user;
  const savedReady = loadSaved(user); // UC-005
  state.roster = user ? (await getOwnRoster(user.id)).data : readVisitorRoster();
  // From the Monday of the check-in week, so the calendar's first row is real nights, not blanks.
  const { data, error } = await db.rpc('get_listing', { p_id: listingId, p_start: dates.checkIn ? mondayOf(dates.checkIn) : null });
  if (error) {
    // Same retry as the results (UC-001 E3).
    main.replaceChildren(el('div', { class: 'card stack empty-state' },
      el('p', {}, "We couldn't load this home. Try again."),
      el('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: init }, 'Try again')));
    return;
  }
  if (!data) return gone(); // UC-003 E1
  state.listing = data;
  // The stay comes from the search and can be changed in the box (UC-004 step 1); a draft saved
  // before signing up wins, with its own dates (BR-ACC-005).
  const saved = readDraft(listingId);
  box.draft = saved ?? { text: '', checkIn: dates.checkIn ?? '', checkOut: dates.checkOut ?? '', pending: false };
  box.confirm = Boolean(saved?.pending && user);
  await savedReady;
  await render();
  trackEvent('listing_viewed', { listing_id: listingId, ...(state.fitClass && { fit_class: state.fitClass }) });
  passReturn();
  // Logging in or out from the header changes who the box sends as.
  onAuthChange((event, who) => {
    if (event === 'SIGNED_IN' && who && who.id !== state.user?.id) loadSaved(who);
    if (event === 'SIGNED_OUT' && state.user) loadSaved(null);
    if (event === 'SIGNED_IN' && who && who.id !== state.user?.id) {
      if (box.draft.pending) signedIn(who);
      else { state.user = who; renderBox(); }
    }
    if (event === 'SIGNED_OUT' && state.user) { state.user = null; renderBox(); }
  });
}

init();

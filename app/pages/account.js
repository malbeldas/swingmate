// My account: profile (UC-032), my places (UC-022), saved roster (BR-ROS-006, AC-002-4), saved homes
// (UC-005) and notifications (BR-MAIL-001). Texts from the prototype's account screen
// (frontend-migration.md), alerts (UC-006) and privacy and data (UC-035).
import { initEvents } from '../events.js';
import { PASS_TEXTS, formatPassEnd } from '../../core/billing.js';
import { getClient } from '../db.js';
import { deleteOwnRoster, getOwnProfile, getOwnRoster, getSessionUser, onAuthChange, photoUrl, saveOwnRoster } from '../session.js';
import { openRosterPicker, rosterLegend, weekGrid } from '../ui/roster-picker.js';
import { initAccountMenu } from '../ui/account-menu.js';
import { loadPlaces, placesSection } from '../ui/my-places.js';
import { loadSavedHomes, savedSection } from '../ui/saved-homes.js';
import { privacySection, signOutHere } from '../ui/privacy.js';
import { alertsSection, loadAlerts } from '../ui/alerts-section.js';
import { ALERT_TEXTS } from '../../core/alerts.js';
import { PRIVACY_TEXTS } from '../../core/privacy.js';
import { openAuthSheet } from '../ui/auth-sheet.js';
import { BUSY_LABELS, busyClick, whileBusy } from '../ui/busy.js';
import { openPhoneSheet } from '../ui/phone-verify.js';
import { PHONE_TEXTS } from '../../core/phone.js';
import { attachSuburbList, resolveSuburb, suburbLabel } from '../suburbs.js';
import { clearVisitorRoster, readVisitorRoster } from '../visitor-roster.js';
import { INTENTS, MESSAGE_RULE_TEXTS, NOTIFY_TEXTS, TEXTS } from '../../core/account.js';
import { formatDay, todayIn } from '../../core/dates.js';
import { AVATAR_MAX_PX, JPEG_QUALITY, PHOTO_INPUT_TYPES, PHOTO_TEXTS, avatarPath, photoIssue, scaleToFit } from '../../core/photo.js';
import { rosterDetailText, rosterSummaryText, rosterWeeks, rosterWithArticle } from '../../core/roster.js';
import {
  BIO_MAX, DISPLAY_NAME_MAX, TEXTS as PROFILE_TEXTS, WORK_TYPE_LABELS, profileIssues, publicBioText, publicCardLine,
} from '../../core/trust.js';

const main = document.getElementById('account-main');

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value == null) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function intentOf(profile) {
  if (profile.is_seeking && profile.is_hosting) return 'both';
  return profile.is_hosting ? 'hosting' : 'seeking';
}

// ---------------------------------------------------------------------------------------------
// Signed out
// ---------------------------------------------------------------------------------------------

function renderSignedOut() {
  main.replaceChildren(el('div', { class: 'card stack empty-state', id: 'signed-out' },
    el('p', { class: 'lead' }, 'Log in to see your profile and your roster.'),
    el('div', { class: 'cta-row' },
      el('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => openAuthSheet({ step: 'login', onDone: start }) }, 'Log in'),
      el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => openAuthSheet({ step: 'signup', onDone: start }) }, 'Sign up'))));
}

// ---------------------------------------------------------------------------------------------
// Profile (UC-032)
// ---------------------------------------------------------------------------------------------

function avatar(name, url) {
  if (url) return el('img', { class: 'avatar', src: url, alt: '', width: '56', height: '56' });
  return el('span', { class: 'avatar', 'aria-hidden': 'true' }, (name.trim()[0] ?? '?').toUpperCase());
}

// BR-PRV-002: decode, scale down and re-encode to JPEG in the browser. Drawing to a canvas keeps
// only the pixels, so EXIF (location, camera) never leaves the device.
async function reencode(file) {
  const bitmap = await createImageBitmap(file);
  const { width, height } = scaleToFit(bitmap.width, bitmap.height, AVATAR_MAX_PX);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', JPEG_QUALITY));
}

function profileSection(ctx) {
  const { user, profile } = ctx;
  const status = el('p', { class: 'notice', role: 'status', id: 'profile-status' });
  const error = el('p', { class: 'form-error', role: 'alert', id: 'profile-error', hidden: true });
  const photoError = el('p', { class: 'form-error', role: 'alert', id: 'photo-error', hidden: true });
  const showError = (box, text) => { box.textContent = text; box.hidden = !text; };

  const name = el('input', { name: 'displayName', autocomplete: 'given-name', maxlength: String(DISPLAY_NAME_MAX), value: profile.display_name ?? '' });
  const work = el('select', { name: 'workType' },
    el('option', { value: '' }, 'Choose one'),
    Object.entries(WORK_TYPE_LABELS).map(([value, label]) => el('option', { value, selected: profile.work_type === value }, label)));
  const suburb = el('input', { name: 'suburb', list: 'profile-suburb-options', autocomplete: 'off', placeholder: 'e.g. Rockingham, WA', value: ctx.suburbText });
  const options = el('datalist', { id: 'profile-suburb-options' });
  const known = attachSuburbList(suburb, options);
  const bio = el('textarea', { name: 'bio', rows: '3', maxlength: String(BIO_MAX), placeholder: "e.g. Quiet, tidy, I'm on site most of the month and home for my R&R." });
  bio.value = profile.bio ?? '';
  const bioCount = el('span', { class: 'hint', id: 'bio-count' });
  let intent = intentOf(profile);
  const intents = el('div', { class: 'segmented', role: 'group', 'aria-label': "I'm here to" },
    INTENTS.map((option) => el('button', {
      type: 'button',
      'aria-pressed': String(intent === option.value),
      onclick: (e) => {
        intent = option.value;
        for (const b of e.currentTarget.parentElement.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
      },
    }, option.label)));

  // "How hosts see you": updated as the person types (BR-TRU-003: only public facts).
  const preview = el('div', { class: 'card stack public-card', id: 'public-card' });
  const renderPreview = () => {
    bioCount.textContent = `${bio.value.length}/${BIO_MAX}`;
    preview.replaceChildren(
      el('span', { class: 'micro' }, 'How hosts see you'),
      el('div', { class: 'row' },
        avatar(name.value, ctx.photoUrl),
        el('div', { class: 'stack-tight' },
          el('strong', {}, name.value.trim() || 'Your name'),
          el('span', { class: 'small' }, publicCardLine({
            workType: work.value || null, baseSuburb: suburb.value.trim(), roster: ctx.roster, phoneVerified: Boolean(user.phone_confirmed_at),
          })))),
      el('span', { class: 'small text-2' }, publicBioText(bio.value)),
    );
  };
  for (const input of [name, work, suburb, bio]) input.addEventListener('input', renderPreview);

  const fileInput = el('input', { type: 'file', accept: PHOTO_INPUT_TYPES.join(','), class: 'visually-hidden', id: 'photo-input' });
  const photoButton = el('label', { class: 'btn btn-secondary btn-sm', for: 'photo-input' }, ctx.photoUrl ? 'Change photo' : 'Add a photo');
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    const issue = photoIssue({ type: file.type, size: file.size });
    if (issue) return showError(photoError, PHOTO_TEXTS[issue]);
    showError(photoError, '');
    photoButton.setAttribute('aria-busy', 'true');
    photoButton.textContent = BUSY_LABELS.uploading;
    fileInput.disabled = true;
    try {
      await uploadPhoto(file);
    } finally {
      photoButton.removeAttribute('aria-busy');
      photoButton.textContent = ctx.photoUrl ? 'Change photo' : 'Add a photo';
      fileInput.disabled = false;
    }
  });
  async function uploadPhoto(file) {
    let blob;
    try { blob = await reencode(file); } catch { return showError(photoError, PHOTO_TEXTS.unreadable); }
    const db = await getClient();
    const path = avatarPath(user.id, crypto.randomUUID());
    const up = await db.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
    if (up.error) return showError(photoError, TEXTS.generic);
    const { error: saveError } = await db.from('profiles').update({ photo_path: path }).eq('id', user.id);
    if (saveError) return showError(photoError, TEXTS.generic);
    if (profile.photo_path) await db.storage.from('avatars').remove([profile.photo_path]);
    profile.photo_path = path;
    ctx.photoUrl = await photoUrl(path);
    photoSlot.replaceChildren(avatar(name.value, ctx.photoUrl));
    renderPreview();
    status.textContent = 'Photo saved.';
    return null;
  }
  const photoSlot = el('div', { id: 'photo-slot' }, avatar(profile.display_name ?? '', ctx.photoUrl));

  // The whole save waits on the button: the suburb lookup and the update.
  const saveButton = el('button', { type: 'submit', class: 'btn btn-primary btn-sm' }, 'Save changes');
  async function saveProfile() {
    status.textContent = '';
    const baseSuburbId = await resolveSuburb(suburb.value, known);
    const issues = profileIssues({ displayName: name.value, baseSuburbId, bio: bio.value, workType: work.value || null });
    if (issues.length) return showError(error, PROFILE_TEXTS[issues[0]]);
    showError(error, '');
    const isSeeking = intent === 'seeking' || intent === 'both';
    const isHosting = intent === 'hosting' || intent === 'both';
    const db = await getClient();
    const { error: saveError } = await db.from('profiles').update({
      display_name: name.value.trim(),
      base_suburb_id: baseSuburbId,
      bio: bio.value.trim() || null,
      work_type: work.value || null,
      is_seeking: isSeeking,
      is_hosting: isHosting,
    }).eq('id', user.id);
    if (saveError) return showError(error, TEXTS.generic);
    status.textContent = 'Changes saved.';
    return null;
  }
  const form = el('form', { class: 'stack', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    return whileBusy(saveButton, BUSY_LABELS.saving, saveProfile);
  } },
  el('div', { class: 'row' }, photoSlot,
    el('div', { class: 'stack-tight' }, photoButton, fileInput,
      el('span', { class: 'hint' }, 'Hosts reply more to profiles with a clear face photo.'))),
  photoError,
  el('div', { class: 'grid-2' },
    el('label', { class: 'field' }, 'Name shown to hosts', name),
    el('label', { class: 'field' }, 'How you work', work)),
  el('label', { class: 'field' }, "Where you're based (suburb)", suburb, el('span', { class: 'hint' }, 'Suburb only. Hosts never see your address.')),
  options,
  el('label', { class: 'field' }, 'About you', bio, bioCount),
  el('fieldset', { class: 'field plain' }, el('legend', {}, "I'm here to"), intents),
  el('div', { class: 'stack-tight', id: 'verification' },
    el('span', { class: 'micro' }, 'Verification'),
    el('span', { class: 'badge verified' }, '✓ Email verified'),
    user.phone_confirmed_at
      ? el('span', { class: 'badge verified' }, '✓ Phone verified')
      : el('div', { class: 'stack-tight', id: 'phone-status' },
        el('span', { class: 'small text-2' }, 'Phone not verified. Optional, some hosts ask for it.'),
        // UC-021 for someone who searches: optional, and the number stays private (BR-TRU-004).
        el('button', {
          type: 'button', class: 'btn btn-secondary btn-sm', id: 'verify-phone',
          onclick: (e) => openPhoneSheet({ onDone: () => e.target.closest('#phone-status')?.replaceWith(el('span', { class: 'badge verified' }, '✓ Phone verified')) }),
        }, PHONE_TEXTS.verifyButton))),
  error,
  saveButton,
  status);

  renderPreview();
  ctx.onRosterChange = renderPreview; // the card shows the roster pattern too
  return el('section', { class: 'card stack', 'aria-labelledby': 'profile-title' }, el('h2', { id: 'profile-title' }, 'Profile'), form, preview);
}

// ---------------------------------------------------------------------------------------------
// Roster (UC-002, BR-ROS-004 to BR-ROS-006, AC-002-4)
// ---------------------------------------------------------------------------------------------

const MY_ROSTER_WEEKS = 12;
const todayInPerth = () => todayIn('Australia/Perth'); // BR-AVL-005

function rosterSection(ctx) {
  const body = el('div', { class: 'stack', id: 'roster-body' });
  const section = el('section', { class: 'card stack', 'aria-labelledby': 'my-roster-title' },
    el('h2', { id: 'my-roster-title' }, ctx.roster ? `My roster · next ${MY_ROSTER_WEEKS} weeks` : 'My roster'), body);
  const error = el('p', { class: 'form-error', role: 'alert', hidden: true });

  // UC-002 step 7 and A1: a roster is saved in the profile; "No fixed roster" deletes it.
  const store = async (roster) => {
    const { error: saveError } = roster ? await saveOwnRoster(ctx.user.id, roster) : await deleteOwnRoster(ctx.user.id);
    if (saveError) return { error: saveError };
    clearVisitorRoster();
    ctx.roster = roster;
    render();
    ctx.onRosterChange?.();
    return {};
  };
  const openPicker = (roster) => openRosterPicker({ roster, today: todayInPerth(), onSave: store });

  const render = () => {
    const today = todayInPerth();
    section.querySelector('h2').textContent = ctx.roster ? `My roster · next ${MY_ROSTER_WEEKS} weeks` : 'My roster';
    if (ctx.roster) {
      body.replaceChildren(
        el('strong', { id: 'roster-summary' }, rosterSummaryText(ctx.roster, today)),
        el('span', { class: 'small text-2', id: 'roster-detail' }, rosterDetailText(ctx.roster, today)),
        weekGrid(rosterWeeks(ctx.roster, today, MY_ROSTER_WEEKS)),
        rosterLegend(),
        el('span', { class: 'small text-2' }, 'Every search and listing uses this roster to show how well a home fits your weeks off.'),
        el('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => openPicker(ctx.roster) }, 'Change roster'));
      return;
    }
    const tried = readVisitorRoster();
    if (tried) {
      body.replaceChildren(
        el('span', {}, `You tried ${rosterWithArticle(tried)} starting ${formatDay(tried.anchor)}.`),
        error,
        el('div', { class: 'cta-row' },
          el('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: busyClick(async () => {
            const result = await store(tried);
            if (result.error) { error.textContent = TEXTS.generic; error.hidden = false; }
          }, BUSY_LABELS.saving) }, 'Save roster'),
          el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => openPicker(tried) }, 'Edit first')));
      return;
    }
    body.replaceChildren(
      el('strong', { id: 'roster-summary' }, rosterSummaryText(null, today)),
      el('span', { class: 'small text-2', id: 'roster-detail' }, rosterDetailText(null, today)),
      el('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => openPicker(null) }, 'Add my roster'));
  };
  render();
  return section;
}

// Notifications (BR-MAIL-001, BR-MAIL-004, BR-MAIL-005, UC-050 A1). The emails link here
// (account.html#notifications). No row means everything on (notification_preferences defaults).
function notificationsSection(ctx) {
  const status = el('p', { class: 'small text-2', role: 'status', id: 'notify-status' });
  const toggle = (key, id, label, hint, hintId = `${id}-hint`) => {
    const box = el('input', { type: 'checkbox', id, checked: ctx.prefs?.[key] ?? true });
    box.addEventListener('change', async () => {
      // Saved at once: the line under the list says so while it goes, then that it's done.
      status.textContent = BUSY_LABELS.saving;
      const db = await getClient();
      const value = box.checked;
      const { error } = ctx.prefs
        ? await db.from('notification_preferences').update({ [key]: value }).eq('user_id', ctx.user.id)
        : await db.from('notification_preferences').insert({ user_id: ctx.user.id, [key]: value });
      if (error) {
        box.checked = !value;
        status.textContent = NOTIFY_TEXTS.failed;
        return;
      }
      ctx.prefs = { ...(ctx.prefs ?? {}), [key]: value };
      status.textContent = NOTIFY_TEXTS.saved;
    });
    return el('label', { class: 'check' }, box, el('span', { class: 'stack-tight' },
      el('span', {}, label),
      el('span', { class: 'small text-2', id: hintId }, hint)));
  };
  return el('section', { class: 'card stack', id: 'notifications', 'aria-labelledby': 'notifications-title' },
    el('h2', { id: 'notifications-title' }, NOTIFY_TEXTS.title),
    toggle('new_messages', 'notify-new-messages', NOTIFY_TEXTS.newMessages, NOTIFY_TEXTS.newMessagesHint, 'notify-hint'),
    toggle('alerts', 'notify-alerts', ALERT_TEXTS.notify, ALERT_TEXTS.notifyHint),
    toggle('reminders', 'notify-reminders', NOTIFY_TEXTS.reminders,
      ctx.hosting ? NOTIFY_TEXTS.remindersHint : NOTIFY_TEXTS.remindersHintSeeker),
    status);
}

// UC-024: hosts choose who can start a conversation with them (BR-TRU-004). Saved at once.
function messageRuleSection(ctx) {
  const status = el('p', { class: 'small text-2', role: 'status', id: 'message-rule-status' });
  const current = ctx.profile.message_rule ?? 'email';
  const options = Object.entries(MESSAGE_RULE_TEXTS.options).map(([value, text]) => {
    const radio = el('input', { type: 'radio', name: 'message-rule', value, checked: value === current });
    radio.addEventListener('change', async () => {
      status.textContent = BUSY_LABELS.saving;
      const db = await getClient();
      const { error } = await db.from('profiles').update({ message_rule: value }).eq('id', ctx.user.id);
      if (error) {
        document.querySelector(`input[name="message-rule"][value="${ctx.profile.message_rule ?? 'email'}"]`).checked = true;
        status.textContent = MESSAGE_RULE_TEXTS.failed;
        return;
      }
      ctx.profile.message_rule = value;
      status.textContent = MESSAGE_RULE_TEXTS.saved;
    });
    return el('label', { class: 'check' }, radio, el('span', { class: 'stack-tight' },
      el('span', {}, text.label),
      el('span', { class: 'small text-2' }, text.hint)));
  });
  return el('section', { class: 'card stack', id: 'who-can-message', 'aria-labelledby': 'who-can-message-title' },
    el('h2', { id: 'who-can-message-title' }, MESSAGE_RULE_TEXTS.title),
    el('fieldset', { class: 'stack-tight plain-fieldset' },
      el('legend', { class: 'visually-hidden' }, MESSAGE_RULE_TEXTS.title), options),
    status);
}

// ---------------------------------------------------------------------------------------------

let shownUserId = null;
// QA-02: the person whose full account is on screen. Logging in fires both the sheet's onDone and
// onAuthChange, so start() runs twice; a second, late draw replaced the form while the person was
// already editing it and wiped what they had picked (e.g. "How you work").
let drawnUserId = null;
let starting = Promise.resolve();

// AC-035-1: once the account is gone, the page says so and the session is cleared on this device.
// shownUserId goes first, so the sign-out doesn't redraw the page as "Log in".
// UC-008 A2: the message pass, shown while billing is on or while the person has one.
function passSection(billing) {
  if (!billing || (billing.mode !== 'on' && !billing.pass_ends_at)) return null;
  return el('section', { class: 'card stack-tight', id: 'message-pass', 'aria-labelledby': 'message-pass-title' },
    el('h2', { id: 'message-pass-title' }, 'Message pass'),
    el('p', { id: 'message-pass-line' }, PASS_TEXTS.accountLine(formatPassEnd(billing.pass_ends_at))));
}

async function renderDeleted() {
  shownUserId = null;
  drawnUserId = null;
  await signOutHere();
  main.replaceChildren(
    el('p', { class: 'lead', role: 'status', id: 'account-deleted' }, PRIVACY_TEXTS.deleted),
    el('a', { class: 'link-btn', href: './' }, 'Back to SwingMate'));
}

// Runs one at a time, and never redraws the account of the person already on screen.
function start() {
  starting = starting.then(draw, draw);
  return starting;
}

async function draw() {
  const { data: user } = await getSessionUser();
  shownUserId = user?.id ?? null;
  if (user && user.id === drawnUserId) return;
  drawnUserId = null;
  if (!user) return renderSignedOut();
  const [{ data: profile }, { data: roster }] = await Promise.all([getOwnProfile(user.id), getOwnRoster(user.id)]);
  // Without the minimum profile, the header opens the profile step (BR-ACC-003).
  if (!profile) {
    main.replaceChildren(el('p', { class: 'lead' }, 'Finish your profile to continue.'),
      el('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => openAuthSheet({ step: 'profile', user, onDone: start }) }, 'Finish your profile'));
    return;
  }
  const db = await getClient();
  const { data: prefs } = await db.from('notification_preferences').select('new_messages, alerts, reminders').eq('user_id', user.id).maybeSingle();
  const [{ rows: listings }, { rows: saved }, { rows: alerts }, { data: billing }] = await Promise.all([loadPlaces(), loadSavedHomes(), loadAlerts(), db.rpc('billing_status')]);
  const ctx = { user, profile, roster, prefs, listings, saved, alerts, onDeleted: renderDeleted, suburbText: await suburbLabel(profile.base_suburb_id), photoUrl: await photoUrl(profile.photo_path) };
  // UC-022: "My places" for hosts, and for anyone who already has a listing or a draft.
  const hosting = profile.is_hosting || listings.length > 0;
  ctx.hosting = hosting;
  main.replaceChildren(...[
    profileSection(ctx), passSection(billing), hosting && placesSection(ctx), rosterSection(ctx), savedSection(ctx), alertsSection(ctx), hosting && messageRuleSection(ctx),
    notificationsSection(ctx), privacySection(ctx),
  ].filter(Boolean));
  drawnUserId = user.id;
  if (['#notifications', '#listings', '#saved', '#alerts', '#privacy'].includes(location.hash)) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

async function init() {
  if (!(await getClient())) {
    main.replaceChildren(el('p', { class: 'lead' }, 'Accounts open with the pilot in Perth.'), el('a', { class: 'link-btn', href: './' }, 'Back to SwingMate'));
    return;
  }
  initEvents('account');
  await initAccountMenu(document.getElementById('account'));
  await start();
  // Logging in or out from the header redraws the page too.
  // Only a change of person redraws, so a token refresh never wipes unsaved edits.
  // Back from Google or a half-finished sign-up, the header asks for the profile; then show the account.
  document.addEventListener('swingmate:profile-done', () => start());
  onAuthChange((event, user) => {
    if ((user?.id ?? null) !== shownUserId) start();
  });
}

init();

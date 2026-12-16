// Header account area: "Log in" and "Sign up" without a session; with one, "Search homes", "List your
// place" and "Messages", and under the name "My account", "Reports" (admins) and "Log out". The links are how people reach the product from the coming
// soon home (DEC-018), which itself links nowhere else.
// Hidden when the host has no database (the coming soon page in production).
import { getClient } from '../db.js';
import { getOwnProfile, getSessionUser, onAuthChange, profileComplete, signOut } from '../session.js';
import { openAuthSheet } from './auth-sheet.js';
import { OAUTH_RETURN_KEY, sessionToast, swapState } from './session-change.js';
import { TEXTS, readRecoveryLink } from '../../core/account.js';
import { isAdmin } from '../../core/moderation.js';
import { BUSY_LABELS, busyClick } from './busy.js';

function button(text, cls, onclick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = text;
  b.addEventListener('click', onclick);
  return b;
}

// One open menu at a time; Escape or a click outside closes it.
function toggle(btn, panel, open = btn.getAttribute('aria-expanded') !== 'true') {
  btn.setAttribute('aria-expanded', String(open));
  panel.classList.toggle('open', open);
}

function closeOnOutside(container) {
  if (container.dataset.menuReady) return;
  container.dataset.menuReady = '1';
  const closeAll = () => container.querySelectorAll('[aria-expanded="true"]').forEach((b) => toggle(b, document.getElementById(b.getAttribute('aria-controls')), false));
  document.addEventListener('click', (e) => { if (!container.contains(e.target)) closeAll(); });
  // Escape hands the focus back to the button that opened the menu, so it never sits on a hidden link.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = [...container.querySelectorAll('[aria-expanded="true"]')];
    if (!open.length) return;
    const back = open.find((b) => b.offsetParent !== null && !b.closest('.account-panel:not(.open)')) ?? open[0];
    closeAll();
    back.focus();
  });
}

async function render(container, user, { askProfile = true } = {}) {
  if (!user) {
    container.replaceChildren(
      button('Log in', 'btn-text', () => openAuthSheet({ step: 'login', onDone: (u) => render(container, u) })),
      button('Sign up', 'btn btn-primary btn-sm', () => openAuthSheet({ step: 'signup', source: 'header', onDone: (u) => render(container, u) })),
    );
    return;
  }
  const { data: profile } = await getOwnProfile(user.id);
  const link = (cls, path, text) => {
    const a = document.createElement('a');
    a.className = cls;
    a.href = new URL(path, import.meta.url).pathname;
    a.textContent = text;
    return a;
  };
  const hello = profile?.display_name ? `Hi, ${profile.display_name}` : 'Your account';
  // UC-001 and UC-020: search and listing a place; UC-033: the inbox. From every page.
  const main = [
    link('account-link account-search', '../../search.html', 'Search homes'),
    link('account-link account-list', '../../list.html', 'List your place'),
    link('account-link account-messages', '../../messages.html', 'Messages'),
  ];
  // UC-032: My account. UC-040: admins reach the report queue from the header too.
  const sub = [
    link('account-link account-name', '../../account.html', 'My account'),
    isAdmin(user) && link('account-link account-admin', '../../admin.html', 'Reports'),
    button('Log out', 'account-link account-logout', busyClick(async () => {
      await swapState(async () => { await signOut(); await render(container, null); });
      sessionToast('out');
    }, BUSY_LABELS.loggingOut)),
  ].filter(Boolean);
  // Wide screens: the three main links in a row and the rest under the name. Phones: one Menu
  // button with everything, so the header stays one line and never scrolls sideways.
  const subPanel = document.createElement('div');
  subPanel.className = 'account-sub';
  subPanel.id = 'account-sub';
  subPanel.append(...sub);
  const nameBtn = button(hello, 'account-hello', () => toggle(nameBtn, subPanel));
  nameBtn.setAttribute('aria-expanded', 'false');
  nameBtn.setAttribute('aria-controls', 'account-sub');
  const subWrap = document.createElement('div');
  subWrap.className = 'account-subwrap';
  subWrap.append(nameBtn, subPanel);
  const panel = document.createElement('div');
  panel.className = 'account-panel';
  panel.id = 'account-panel';
  panel.append(...main, subWrap);
  const menuBtn = button('Menu', 'btn btn-secondary btn-sm account-toggle', () => toggle(menuBtn, panel));
  menuBtn.setAttribute('aria-expanded', 'false');
  menuBtn.setAttribute('aria-controls', 'account-panel');
  container.replaceChildren(menuBtn, panel);
  closeOnOutside(container);
  // Back from Google (or a half-finished sign-up): finish the minimum profile here (BR-ACC-003).
  // The page under the header hears it too, so it can stop asking for the profile (account.html).
  if (askProfile && !profileComplete(profile)) openAuthSheet({ step: 'profile', user, onDone: (u) => {
    render(container, u);
    document.dispatchEvent(new CustomEvent('swingmate:profile-done'));
  } });
}

// NTF-002 link: take the one-time token out of the address bar first, so it never stays in the
// history, then spend it and ask for the new password. A used or expired link goes back to
// "Reset your password" with a message. Returns whether the sheet was opened.
async function openRecoveryLink(db, container) {
  const link = readRecoveryLink(location.href);
  if (!link) return false;
  history.replaceState(history.state, '', link.cleanUrl);
  const { data, error } = await db.auth.verifyOtp({ token_hash: link.tokenHash, type: 'recovery' });
  const onDone = (u) => render(container, u);
  if (error) openAuthSheet({ step: 'forgot', error: TEXTS.resetExpired, onDone });
  else openAuthSheet({ step: 'newPassword', user: data.user, onDone });
  return true;
}

export async function initAccountMenu(container) {
  const db = container ? await getClient() : null;
  if (!db) return;
  container.hidden = false;
  const recovering = await openRecoveryLink(db, container);
  const { data: user } = await getSessionUser();
  // While the new-password sheet is open, the profile step waits: the sheet asks for it after saving.
  await render(container, user, { askProfile: !recovering });
  // Back from Google or Facebook: the same note as an email log in.
  let returning = false;
  try { returning = sessionStorage.getItem(OAUTH_RETURN_KEY) === '1'; sessionStorage.removeItem(OAUTH_RETURN_KEY); } catch { /* private mode */ }
  if (returning && user) sessionToast('in');
  onAuthChange((event) => {
    if (event === 'SIGNED_OUT') render(container, null);
  });
}

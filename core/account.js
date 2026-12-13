// Sign-up and log-in rules that don't need the network (UC-030, BR-ACC-001, BR-ACC-002, BR-TRU-007).
import { isDisposableEmail } from './text-checks.js';

export const PASSWORD_MIN = 8; // BR-ACC-002
export const CODE_LENGTH = 6; // BR-ACC-002, NTF-001

export const TEXTS = {
  // INT-004 (Turnstile): the security check before sign-up, log-in and reset emails.
  captchaBlocked: 'Something blocked our security check. Disable blockers or try another browser.',
  captchaFailed: 'Our security check didn’t go through. Try again.',
  // UC-030 A1: signed up again with an email that already has an account, and another password.
  emailHasAccount: 'This email already has an account. Log in, or use Forgot password if you don’t remember it.',
  emailInvalid: 'Enter a valid email address',
  emailDisposable: 'Please use a permanent email address.',
  passwordShort: `At least ${PASSWORD_MIN} characters`,
  codeInvalid: 'That code is wrong or has expired. Check it or send a new one.',
  credentials: 'Email or password is wrong.',
  rateLimited: 'Wait a minute before asking for another code.',
  notConfirmed: 'Confirm your email first. We can send you a new code.',
  googleDown: "Google sign-in isn't working right now. Use your email instead.",
  facebookDown: "Facebook sign-in isn't working right now. Use your email instead.",
  termsRequired: 'Accept the Terms of Use and Privacy Policy to continue',
  resetExpired: 'That reset link has expired or was already used. Ask for a new one below.',
  samePassword: 'Choose a password different from your current one.',
  generic: 'Something went wrong. Try again.',
};

// BR-ACC-001: one account; the intent switches on seeking, hosting or both.
export const INTENTS = [
  { value: 'seeking', label: 'Find a place' },
  { value: 'hosting', label: 'List a place' },
  { value: 'both', label: 'Both' },
];

export function intentFlags(intent) {
  return {
    isSeeking: intent === 'seeking' || intent === 'both',
    isHosting: intent === 'hosting' || intent === 'both',
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmail(email) {
  return EMAIL_RE.test(String(email ?? '').trim());
}

// UC-030 E1 and E3: checked before sending; the database checks the email again (sign-up hook).
export function signupIssues({ email, password }) {
  const out = [];
  const clean = String(email ?? '').trim();
  if (!isEmail(clean)) out.push('emailInvalid');
  else if (isDisposableEmail(clean)) out.push('emailDisposable');
  if (String(password ?? '').length < PASSWORD_MIN) out.push('passwordShort');
  return out;
}

export function passwordHint(password) {
  const n = String(password ?? '').length;
  return n > 0 && n < PASSWORD_MIN ? `${TEXTS.passwordShort} (${n} so far)` : TEXTS.passwordShort;
}

// Keeps digits only, up to the code length, for the code field.
export function cleanCode(value) {
  return String(value ?? '').replace(/\D/g, '').slice(0, CODE_LENGTH);
}

// Supabase Auth errors to words a person understands. Unknown errors get the generic text.
export function authErrorText(error) {
  if (!error) return '';
  const code = String(error.code ?? '');
  const message = String(error.message ?? '');
  if (message === TEXTS.emailDisposable) return TEXTS.emailDisposable;
  if (code === 'otp_expired' || code === 'otp_disabled' || /token has expired|invalid/i.test(message) && /otp|token/i.test(message)) {
    return TEXTS.codeInvalid;
  }
  if (code === 'captcha_failed') return TEXTS.captchaFailed;
  if (code === 'invalid_credentials') return TEXTS.credentials;
  if (code === 'email_not_confirmed') return TEXTS.notConfirmed;
  if (code.startsWith('over_') || error.status === 429) return TEXTS.rateLimited;
  if (code === 'weak_password') return TEXTS.passwordShort;
  if (code === 'same_password') return TEXTS.samePassword;
  if (code === 'email_address_invalid') return TEXTS.emailInvalid;
  return TEXTS.generic;
}

// UC-031 E1 and AC-031-1: the same words whether or not the email has an account.
export function resetSentText(email) {
  return `If there's an account for ${String(email ?? '').trim()}, a reset link is on its way. It works for 1 hour. Check your spam folder too.`;
}

// NTF-002: the reset email links to the site with `?token_hash=…&type=recovery`. The page reads it,
// spends it once and removes it from the address bar. Returns null for any other URL.
export function readRecoveryLink(href) {
  let url;
  try { url = new URL(href); } catch { return null; }
  const tokenHash = url.searchParams.get('token_hash');
  if (url.searchParams.get('type') !== 'recovery' || !tokenHash) return null;
  url.searchParams.delete('token_hash');
  url.searchParams.delete('type');
  return { tokenHash, cleanUrl: url.pathname + url.search + url.hash };
}

// "Notifications" in My account (BR-MAIL-001, BR-MAIL-005, UC-050 A1). Reminders (NTF-004, NTF-006)
// show only to hosts.
export const NOTIFY_TEXTS = {
  title: 'Notifications',
  newMessages: 'Email me when I get a new message',
  newMessagesHint: 'We always email you about a new enquiry, even with this off.',
  reminders: 'Send me reminders and follow-ups',
  remindersHint: 'An enquiry you haven’t answered in 2 days, a calendar check every 30 days, and one email asking if you found a place.',
  remindersHintSeeker: 'Two weeks after you message a host, one email asking if you found a place.',
  saved: 'Saved.',
  failed: 'We couldn’t save that. Try again.',
};

// INT-004: the auth options with the captcha token, only when there is one (no site key, as in
// local and CI, means no captcha). supabase-js sends it as gotrue_meta_security.captcha_token.
export function withCaptcha(options, token) {
  return token ? { ...(options ?? {}), captchaToken: token } : { ...(options ?? {}) };
}

// UC-024 and BR-TRU-004: "Who can message you", for hosts. It applies to all their listings and
// never closes conversations already open (AC-024-1).
export const MESSAGE_RULE_TEXTS = {
  title: 'Who can message you',
  options: {
    email: { label: 'Anyone with a verified email', hint: 'The default. Most hosts keep it.' },
    phone: { label: 'Only people with a verified phone', hint: 'Fewer messages, but each person has proven a mobile number. Conversations already open carry on.' },
  },
  saved: 'Saved. It applies to all your listings.',
  failed: 'We couldn’t save that. Try again.',
};

// UC-030 A1: with email confirmation on, signing up with an email that is already confirmed sends
// no code and returns a stand-in user with no identities (supabase.com/docs/reference/javascript/auth-signup).
export function isRepeatedSignup(user) {
  return Array.isArray(user?.identities) && user.identities.length === 0;
}

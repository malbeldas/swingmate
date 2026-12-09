// One field, one calendar for a date range (Maxi, 9 Dec 2026): a tap on the field opens a calendar,
// the first day tapped is the start and the second the end, and the calendar closes by itself. It
// replaces the From/To pair. The values still live in two hidden inputs (name="checkIn" and
// name="checkOut", or whatever the page uses), so forms and code that read them don't change; each
// pick fires 'change' on both. Desktop: two months under the field. Phone: one month in a sheet
// from the bottom. Logic in core/date-range.js.
import { addMonths, dayDisabled, dayRole, longDate, monthGrid, monthOf, nightCount, pickDay, pickHint, rangeText } from '../../core/date-range.js';
import { addDays, formatDay } from '../../core/dates.js';
import { el } from './dom.js';

const WIDE = '(min-width: 720px)';
const WEEK_HEAD = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const WEEK_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const CLOSE_AFTER_MS = 260;
const CALENDAR_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';

let dialog;
let current; // the open field: { field, draft, view, hover, focusDay, keyboard, closing }

// The field's markup, for pages that draw it from JS. HTML pages write the same thing by hand so
// nothing jumps when the script arrives:
// <div class="field date-range" id="X">
//   <span class="date-range-label" id="X-label">Dates</span>
//   <button type="button" class="date-range-btn is-empty" aria-haspopup="dialog" aria-labelledby="X-label X-value">
//     <span class="date-range-value" id="X-value">Add dates</span></button>
//   <input type="hidden" name="checkIn"><input type="hidden" name="checkOut">
// </div>
export function dateRangeMarkup({ id, label, names = ['checkIn', 'checkOut'], values = ['', ''], describedBy, empty = 'Add dates' }) {
  return el('div', { class: 'field date-range', id },
    el('span', { class: 'date-range-label', id: `${id}-label` }, label),
    el('button', { type: 'button', class: 'date-range-btn is-empty', 'aria-haspopup': 'dialog', 'aria-labelledby': `${id}-label ${id}-value`, 'aria-describedby': describedBy },
      el('span', { class: 'date-range-value', id: `${id}-value` }, empty)),
    el('input', { type: 'hidden', name: names[0], value: values[0] }),
    el('input', { type: 'hidden', name: names[1], value: values[1] }));
}

// root: the .date-range element. mode: 'stay' (check-out after check-in) or 'nights' (first and
// last night, both included). labels: words for the two ends, shown above the calendar.
// min/max: the days the start can be (ISO). Returns a small handle for the page.
export function attachDateRange(root, { mode = 'stay', title, labels = { start: 'Check-in', end: 'Check-out' }, min = '', max = '', empty = 'Add dates', disabled = false, onChange = () => {} } = {}) {
  const [startInput, endInput] = root.querySelectorAll('input[type=hidden]');
  const button = root.querySelector('.date-range-btn');
  const value = root.querySelector('.date-range-value');
  button.insertAdjacentHTML('afterbegin', CALENDAR_ICON);
  const field = {
    root, button, startInput, endInput, mode, labels, min, max, empty, onChange,
    title: title ?? root.querySelector('.date-range-label')?.textContent ?? 'Dates',
    get range() { return { start: startInput.value, end: endInput.value }; },
  };
  const paintButton = () => {
    const text = rangeText(field.range, mode, empty);
    value.textContent = text;
    button.classList.toggle('is-empty', text === empty);
  };
  field.paintButton = paintButton;
  button.disabled = disabled;
  button.addEventListener('click', () => open(field));
  paintButton();

  return {
    root,
    button,
    // Set both ends from code (a search in the URL, a saved draft). Fires no 'change'.
    set(start, end) { startInput.value = start || ''; endInput.value = end || ''; paintButton(); },
    get value() { return field.range; },
    setInvalid(invalid) { button.setAttribute('aria-invalid', String(Boolean(invalid))); },
    setLimits(limits) { Object.assign(field, limits); },
    focus() { button.focus(); },
  };
}

function commit(field, range) {
  field.startInput.value = range.start;
  field.endInput.value = range.end;
  field.paintButton();
  field.button.removeAttribute('aria-invalid');
  for (const input of [field.startInput, field.endInput]) input.dispatchEvent(new Event('change', { bubbles: true }));
  field.onChange({ ...range });
}

function months() {
  return matchMedia(WIDE).matches ? 2 : 1;
}

function viewLimits(field) {
  const today = field.min || new Date().toISOString().slice(0, 10);
  const last = field.max ? addDays(field.max, 90) : addDays(today, 730);
  return { first: monthOf(today), last: monthOf(last) };
}

function build() {
  dialog = el('dialog', { class: 'range-pop', 'aria-labelledby': 'range-title', id: 'date-range-picker' });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dialog.addEventListener('close', () => { current = null; });
  window.addEventListener('resize', () => { if (dialog.open) { render(); place(); } });
  document.body.append(dialog);
}

function open(field) {
  if (!dialog) build();
  const range = field.range;
  const { first } = viewLimits(field);
  const start = range.start && monthOf(range.start) >= first ? monthOf(range.start) : first;
  current = { field, draft: { ...range }, view: start, hover: '', focusDay: range.start || field.min || '', keyboard: false };
  render();
  dialog.showModal();
  place();
  focusDay();
}

// Escape, the backdrop and × keep what was there before an unfinished pick.
function close() {
  if (!current) return;
  const { field } = current;
  if (dialog.open) dialog.close();
  current = null;
  field.button.focus();
}

function place() {
  if (!current) return;
  if (!matchMedia(WIDE).matches) { dialog.style.removeProperty('top'); dialog.style.removeProperty('left'); return; }
  const r = current.field.button.getBoundingClientRect();
  const { offsetWidth: w, offsetHeight: h } = dialog;
  const left = Math.max(8, Math.min(r.left, innerWidth - w - 8));
  const below = r.bottom + 8;
  const top = below + h <= innerHeight - 8 ? below : Math.max(8, Math.min(r.top - h - 8, innerHeight - h - 8));
  dialog.style.left = `${left}px`;
  dialog.style.top = `${top}px`;
}

function render() {
  const { field, draft, view } = current;
  const count = months();
  const { first, last } = viewLimits(field);
  const nights = nightCount(draft, field.mode);
  const next = !draft.start ? 'start' : !draft.end ? 'end' : '';
  const end = (key, text) => el('div', { class: `range-end${key === next ? ' is-next' : ''}` },
    el('span', { class: 'micro' }, field.labels[key]),
    el('strong', {}, draft[key] ? formatDay(draft[key]) : text));
  const grids = Array.from({ length: count }, (_, i) => monthGrid(addMonths(view, i)));

  dialog.replaceChildren(
    el('div', { class: 'range-head' },
      el('h2', { id: 'range-title', class: 'visually-hidden' }, field.title),
      el('div', { class: 'range-ends' }, end('start', 'Add date'), el('span', { class: 'range-arrow', 'aria-hidden': 'true' }, '→'), end('end', 'Add date')),
      el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: close }, '×')),
    el('div', { class: `range-months months-${count}` },
      grids.map((g, i) => el('div', { class: 'range-month' },
        el('div', { class: 'range-month-head' },
          i === 0 ? el('button', { type: 'button', class: 'range-nav', 'aria-label': 'Previous month', disabled: view <= first, onclick: () => shift(-1) }, '‹') : el('span'),
          el('h3', { 'aria-live': i === 0 ? 'polite' : null }, g.label),
          i === count - 1 ? el('button', { type: 'button', class: 'range-nav', 'aria-label': 'Next month', disabled: addMonths(view, count - 1) >= last, onclick: () => shift(1) }, '›') : el('span')),
        el('div', { class: 'range-grid', role: 'grid', 'aria-label': g.label },
          el('div', { class: 'range-week', role: 'row' }, WEEK_HEAD.map((d, k) => el('span', { role: 'columnheader', 'aria-label': WEEK_NAMES[k] }, d))),
          g.weeks.map((w) => el('div', { class: 'range-week', role: 'row' }, w.map((day) => day
            ? el('button', { type: 'button', class: 'range-day', role: 'gridcell', 'data-date': day, tabindex: '-1' }, el('span', {}, String(Number(day.slice(8)))))
            : el('span', { class: 'range-blank', role: 'gridcell' })))))))),
    el('p', { class: 'range-hint', id: 'range-hint', 'aria-live': 'polite' }, pickHint(draft, field.mode, { start: field.labels.start.toLowerCase(), end: field.labels.end.toLowerCase() })),
    el('div', { class: 'range-foot' },
      el('button', { type: 'button', class: 'btn-text', id: 'range-clear', disabled: !draft.start, onclick: clear }, 'Clear dates'),
      el('button', { type: 'button', class: 'btn btn-primary btn-sm', id: 'range-done', disabled: Boolean(draft.start && !draft.end), onclick: done },
        nights ? `Done · ${nights} ${nights === 1 ? 'night' : 'nights'}` : 'Done')));

  const grid = dialog.querySelector('.range-months');
  grid.addEventListener('click', (e) => { const b = e.target.closest('.range-day'); if (b) tap(b.dataset.date); });
  grid.addEventListener('pointerover', (e) => {
    const b = e.target.closest('.range-day');
    if (b && current.draft.start && !current.draft.end) { current.hover = b.dataset.date; paint(); }
  });
  grid.addEventListener('pointerleave', () => { if (current?.hover) { current.hover = ''; paint(); } });
  grid.addEventListener('keydown', keydown);
  paint();
}

// Day classes only, so hovering doesn't rebuild the calendar.
function paint() {
  const { field, draft, hover, focusDay: focused } = current;
  const today = field.min;
  const buttons = [...dialog.querySelectorAll('.range-day')];
  const roving = buttons.find((b) => b.dataset.date === focused && b.getAttribute('aria-disabled') !== 'true')
    ?? buttons.find((b) => b.dataset.date === draft.start) ?? buttons.find((b) => !dayDisabled(b.dataset.date, draft, field));
  for (const b of buttons) {
    const day = b.dataset.date;
    const role = dayRole(day, draft, hover, field.mode);
    const off = dayDisabled(day, draft, field);
    b.classList.toggle('is-start', role.start);
    b.classList.toggle('is-end', role.end);
    b.classList.toggle('is-between', role.between);
    b.classList.toggle('is-preview', role.preview);
    b.classList.toggle('join-right', role.joinRight);
    b.classList.toggle('join-left', role.joinLeft);
    b.classList.toggle('is-today', day === today);
    b.setAttribute('aria-disabled', String(off));
    b.setAttribute('aria-selected', String(role.start || role.end));
    const what = role.start ? `, ${field.labels.start}` : role.end && !role.preview ? `, ${field.labels.end}` : off ? ', not available' : '';
    b.setAttribute('aria-label', `${longDate(day)}${what}`);
    b.tabIndex = b === roving ? 0 : -1;
  }
}

function focusDay() {
  const b = dialog.querySelector('.range-day[tabindex="0"]');
  if (b) b.focus();
}

function shift(n) {
  current.view = addMonths(current.view, n);
  render();
  place();
}

function tap(day) {
  const { field } = current;
  if (dayDisabled(day, current.draft, field)) return;
  const next = pickDay(current.draft, day, field.mode);
  current.draft = { start: next.start, end: next.end };
  current.focusDay = day;
  current.hover = '';
  render();
  dialog.querySelector(`.range-day[data-date="${day}"]`)?.focus();
  if (next.done) {
    commit(field, current.draft);
    const closing = current;
    setTimeout(() => { if (current === closing) close(); }, CLOSE_AFTER_MS);
  }
}

function clear() {
  current.draft = { start: '', end: '' };
  commit(current.field, current.draft);
  render();
  focusDay();
}

function done() {
  const { draft, field } = current;
  if (draft.start && !draft.end) return;
  const before = field.range;
  if (draft.start !== before.start || draft.end !== before.end) commit(field, draft);
  close();
}

const KEYS = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

function keydown(e) {
  const b = e.target.closest('.range-day');
  if (!b) return;
  if (!(e.key in KEYS)) return;
  e.preventDefault();
  const day = addDays(b.dataset.date, KEYS[e.key]);
  const { first, last } = viewLimits(current.field);
  if (monthOf(day) < first || monthOf(day) > last) return;
  current.focusDay = day;
  const shown = monthOf(day) >= current.view && monthOf(day) < addMonths(current.view, months());
  if (!shown) { current.view = monthOf(day) < current.view ? monthOf(day) : addMonths(monthOf(day), 1 - months()); render(); place(); }
  const target = dialog.querySelector(`.range-day[data-date="${day}"]`);
  for (const other of dialog.querySelectorAll('.range-day')) other.tabIndex = other === target ? 0 : -1;
  target?.focus();
}

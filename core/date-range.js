// One calendar for a date range (Maxi, 9 Dec 2026): the first tap picks the start, the second the
// end, so From and To are one action. Pure logic for app/ui/date-range.js: month grids, what a tap
// does and what the field says. Two modes:
// - 'stay': check-in and check-out days; check-out is after check-in (BR-SRC-001, validateStay).
// - 'nights': first and last night, both included; one night is start = end (BR-AVL-003 ranges).
import { addDays, daysBetween, formatRange, isIsoDate } from './dates.js';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// '2026-12-09' → '2026-12-01'
export function monthOf(iso) {
  return `${iso.slice(0, 7)}-01`;
}

// '2026-12-01', 1 → '2027-01-01'
export function addMonths(monthIso, n) {
  const [y, m] = monthIso.split('-').map(Number);
  const index = y * 12 + (m - 1) + n;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}-01`;
}

// Monday-first weeks of a month; days outside it are null so the grid keeps its columns.
export function monthGrid(monthIso) {
  const [y, m] = monthIso.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length }, (_, i) => addDays(monthIso, i))];
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return { month: monthIso, label: `${MONTH_NAMES[m - 1]} ${y}`, weeks };
}

// 'Wednesday 9 December 2026', for screen readers and the cell's title.
export function longDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const weekday = WEEKDAYS[(new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7];
  return `${weekday} ${d} ${MONTH_NAMES[m - 1]} ${y}`;
}

function clean(range) {
  return { start: isIsoDate(range?.start) ? range.start : '', end: isIsoDate(range?.end) ? range.end : '' };
}

// What a tap on `day` does. A complete range, or a day before the start (or the start itself in
// 'stay' mode), starts again. `done` is true when the tap closed the range.
export function pickDay(range, day, mode = 'stay') {
  const { start, end } = clean(range);
  const startsAgain = !start || end || (mode === 'stay' ? day <= start : day < start);
  if (startsAgain) return { start: day, end: '', done: false };
  return { start, end: day, done: true };
}

// Which days can be tapped. The start is limited to [min, max]; the end only needs to come after
// the start (BR-SRC-002 caps long stays later, it doesn't stop them).
export function dayDisabled(day, range, { min, max } = {}) {
  const { start, end } = clean(range);
  if (min && day < min) return true;
  const choosingEnd = start && !end;
  if (choosingEnd) return false;
  return Boolean(max && day > max);
}

// The look of one day: the ends of the range and the days between. `hover` previews the end while
// the end is still to pick.
export function dayRole(day, range, hover = '', mode = 'stay') {
  const { start, end } = clean(range);
  const last = end || (start && hover && (mode === 'stay' ? hover > start : hover >= start) ? hover : '');
  const spans = Boolean(start && last && last !== start);
  return {
    start: day === start,
    end: Boolean(last) && day === last,
    between: spans && day > start && day < last,
    // The band between the two ends reaches into the end cells only when they are different days.
    joinRight: spans && day === start,
    joinLeft: spans && day === last,
    preview: !end && Boolean(last),
  };
}

export function nightCount(range, mode = 'stay') {
  const { start, end } = clean(range);
  if (!start || !end) return 0;
  return daysBetween(start, end) + (mode === 'nights' ? 1 : 0);
}

function nightsText(n) {
  return `${n} ${n === 1 ? 'night' : 'nights'}`;
}

// What the field shows: 'Add dates', or '7 – 21 Dec · 14 nights' (same line as datesLine).
export function rangeText(range, mode = 'stay', empty = 'Add dates') {
  const { start, end } = clean(range);
  if (!start || !end) return empty;
  return `${formatRange(start, end)} · ${nightsText(nightCount({ start, end }, mode))}`;
}

// The line under the calendar, telling what the next tap does.
export function pickHint(range, mode = 'stay', labels = {}) {
  const { start, end } = clean(range);
  const { start: startLabel = 'check-in', end: endLabel = 'check-out' } = labels;
  if (!start) return `Tap your ${startLabel} day`;
  if (!end) return mode === 'nights' ? `Now tap the ${endLabel} (the same day for one night)` : `Now tap your ${endLabel} day`;
  return rangeText({ start, end }, mode);
}

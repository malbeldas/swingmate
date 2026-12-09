// One calendar for a date range (Maxi, 9 Dec 2026): core/date-range.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonths, dayDisabled, dayRole, longDate, monthGrid, monthOf, nightCount, pickDay, pickHint, rangeText,
} from '../../core/date-range.js';

test('UC-001 step 3 the month grid starts on Monday and keeps full weeks', () => {
  const dec = monthGrid('2026-12-01'); // 1 Dec 2026 is a Tuesday
  assert.equal(dec.label, 'December 2026');
  assert.deepEqual(dec.weeks[0].slice(0, 2), [null, '2026-12-01']);
  assert.ok(dec.weeks.every((w) => w.length === 7));
  assert.equal(dec.weeks.flat().filter(Boolean).length, 31);
  assert.equal(dec.weeks.flat().filter(Boolean).at(-1), '2026-12-31');
  const feb = monthGrid('2027-02-01'); // 1 Feb 2027 is a Monday, 28 days: 4 weeks exactly
  assert.equal(feb.weeks.length, 4);
  assert.equal(feb.weeks[0][0], '2027-02-01');
});

test('UC-001 step 3 months move across the year', () => {
  assert.equal(monthOf('2026-12-09'), '2026-12-01');
  assert.equal(addMonths('2026-12-01', 1), '2027-01-01');
  assert.equal(addMonths('2027-01-01', -1), '2026-12-01');
  assert.equal(addMonths('2026-11-01', 14), '2028-01-01');
  assert.equal(longDate('2026-12-09'), 'Wednesday 9 December 2026');
});

test('BR-SRC-001 stay mode: first tap is check-in, second is check-out, both in one go', () => {
  let r = pickDay({ start: '', end: '' }, '2026-12-12');
  assert.deepEqual(r, { start: '2026-12-12', end: '', done: false });
  r = pickDay(r, '2026-12-19');
  assert.deepEqual(r, { start: '2026-12-12', end: '2026-12-19', done: true });
  // Check-out is after check-in: the same day or an earlier one starts again.
  assert.deepEqual(pickDay({ start: '2026-12-12', end: '' }, '2026-12-12'), { start: '2026-12-12', end: '', done: false });
  assert.deepEqual(pickDay({ start: '2026-12-12', end: '' }, '2026-12-10'), { start: '2026-12-10', end: '', done: false });
  // A complete range: the next tap starts a new one.
  assert.deepEqual(pickDay({ start: '2026-12-12', end: '2026-12-19' }, '2026-12-25'), { start: '2026-12-25', end: '', done: false });
});

test('BR-AVL-003 nights mode: one night is the same day twice', () => {
  assert.deepEqual(pickDay({ start: '2026-12-12', end: '' }, '2026-12-12', 'nights'), { start: '2026-12-12', end: '2026-12-12', done: true });
  assert.equal(nightCount({ start: '2026-12-12', end: '2026-12-12' }, 'nights'), 1);
  assert.equal(nightCount({ start: '2026-12-12', end: '2026-12-15' }, 'nights'), 4);
  assert.equal(nightCount({ start: '2026-12-12', end: '2026-12-15' }), 3);
  assert.equal(rangeText({ start: '2026-12-12', end: '2026-12-12' }, 'nights'), '12 Dec · 1 night');
});

test('BR-SRC-001 check-in from today to 12 months ahead; check-out only after check-in', () => {
  const limits = { min: '2026-12-09', max: '2027-12-09' };
  assert.equal(dayDisabled('2026-12-08', {}, limits), true);
  assert.equal(dayDisabled('2026-12-09', {}, limits), false);
  assert.equal(dayDisabled('2027-12-10', {}, limits), true);
  // Choosing check-out: past the start limit is fine (BR-SRC-002 caps long stays later).
  assert.equal(dayDisabled('2027-12-20', { start: '2027-12-01', end: '' }, limits), false);
  assert.equal(dayDisabled('2026-12-08', { start: '2027-12-01', end: '' }, limits), true);
});

test('UC-001 step 3 the range is drawn from the ends, with a preview while choosing the end', () => {
  const range = { start: '2026-12-12', end: '2026-12-15' };
  assert.deepEqual(dayRole('2026-12-12', range), { start: true, end: false, between: false, joinRight: true, joinLeft: false, preview: false });
  assert.equal(dayRole('2026-12-13', range).between, true);
  assert.equal(dayRole('2026-12-15', range).joinLeft, true);
  assert.equal(dayRole('2026-12-16', range).between, false);
  const half = { start: '2026-12-12', end: '' };
  assert.equal(dayRole('2026-12-14', half, '2026-12-14').end, true);
  assert.equal(dayRole('2026-12-14', half, '2026-12-14').preview, true);
  assert.equal(dayRole('2026-12-13', half, '2026-12-14').between, true);
  assert.equal(dayRole('2026-12-13', half, '2026-12-10').between, false); // hovering before the start
  assert.equal(dayRole('2026-12-12', half, '2026-12-12').joinRight, false);
});

test('UC-001 step 3 the field and the hint say what is picked and what comes next', () => {
  assert.equal(rangeText({ start: '', end: '' }), 'Add dates');
  assert.equal(rangeText({ start: '2026-12-12', end: '' }), 'Add dates');
  assert.equal(rangeText({ start: '2026-12-07', end: '2026-12-21' }), '7 – 21 Dec · 14 nights');
  assert.equal(rangeText({ start: '2026-11-30', end: '2026-12-01' }), '30 Nov – 1 Dec · 1 night');
  assert.equal(rangeText({ start: 'soon', end: '2026-12-01' }, 'stay', 'Pick'), 'Pick');
  assert.equal(pickHint({}), 'Tap your check-in day');
  assert.equal(pickHint({ start: '2026-12-12' }, 'stay', { start: 'move in', end: 'move out' }), 'Now tap your move out day');
  assert.match(pickHint({ start: '2026-12-12' }, 'nights', { end: 'last night' }), /same day for one night/);
  assert.equal(pickHint({ start: '2026-12-07', end: '2026-12-21' }), '7 – 21 Dec · 14 nights');
});

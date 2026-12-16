// Roster cycles across a leap day, and a host blocking and restoring a night (QA pass, Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needFor, computeFit } from '../../core/fit.js';
import { listingNights } from '../../core/availability.js';
import { addDays } from '../../core/dates.js';

const start = '2028-02-16';
const roster = { daysOn: 14, daysOff: 7, anchor: start, fliesHomeLastDay: true, fliesOutFirstDay: true };
const nights = needFor({ roster }, start).nights;

test('AC-001-2 each of four cycles starts its eight nights on day fourteen, including leap day', () => {
  assert.deepEqual(nights, [13, 34, 55, 76].flatMap(offset =>
    Array.from({ length: 8 }, (_, i) => addDays(start, offset + i))));
  assert.equal(nights[0], '2028-02-29');
});

test('AC-002-2 flying out early removes only the last night of each break', () => {
  const early = needFor({ roster: { ...roster, fliesOutFirstDay: false } }, start);
  assert.deepEqual(early.nights, nights.filter((_, i) => i % 8 !== 7));
});

test('AC-022-1 blocking leap night and restoring it changes fit without losing other nights', () => {
  const fit = exceptions => computeFit(nights, listingNights({
    availabilityType: 'from_date', availableFrom: start, exceptions,
  }, start, 84, start), start);
  assert.equal(fit([]).fitClass, 'full');
  const blocked = fit([{ night: '2028-02-29', available: false }]);
  assert.deepEqual(blocked.missing, ['2028-02-29']);
  assert.equal(blocked.free, 31);
  assert.equal(blocked.fitClass, 'strong');
  assert.deepEqual(fit([{ night: '2028-02-29', available: true }]), fit([]));
});

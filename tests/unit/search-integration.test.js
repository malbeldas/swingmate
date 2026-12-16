// Roster, dates, host exceptions and ranking together, in memory (QA pass, Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../../core/dates.js';
import { listingNights } from '../../core/availability.js';
import { computeFit, needFor, visibleResults, sortResults } from '../../core/fit.js';

const start = '2028-02-25';
const checkOut = '2028-03-06';
const roster = { anchor: start, daysOn: 14, daysOff: 7, fliesHomeLastDay: true, fliesOutFirstDay: true };
const { nights } = needFor({ roster, checkIn: start, checkOut }, start);

function home(id, priceWeekly, blocked) {
  const availability = listingNights({
    availabilityType: 'from_date', availableFrom: start,
    exceptions: blocked.map(night => ({ night, available: false })),
  }, start, 84, start);
  return { id, priceWeekly, ...computeFit(nights, availability, start) };
}

test('AC-001-1 explicit stay overrides roster, includes leap night and excludes blocked checkout', () => {
  assert.deepEqual(nights, Array.from({ length: 10 }, (_, i) => addDays(start, i)));
  assert.equal(home('a', 300, [checkOut]).fitClass, 'full');
  assert.deepEqual(home('a', 300, ['2028-02-29', checkOut]).missing, ['2028-02-29']);
});

test('AC-001-3 AC-001-4 host exceptions feed ranking and near matches at 90%, 60% and 50%', () => {
  const homes = [
    home('poor', 100, nights.slice(0, 5)), home('partial', 120, nights.slice(0, 4)),
    home('strong', 150, [start]), home('expensive', 330, []), home('cheap', 280, []),
  ];
  const sorted = sortResults(homes);
  assert.deepEqual(sorted.map(h => h.fitClass), ['full', 'full', 'strong', 'partial', 'poor']);
  const result = visibleResults(sorted);
  assert.deepEqual(result.shown.map(h => h.id), ['cheap', 'expensive', 'strong']);
  assert.equal(result.nearCount, 1);
  assert.equal(result.poorCount, 1);
  assert.deepEqual(visibleResults(sorted, { showNear: true }).shown.map(h => h.id),
    ['cheap', 'expensive', 'strong', 'partial']);
});

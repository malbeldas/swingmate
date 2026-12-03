import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRoster, neededNights } from '../../core/roster.js';
import { freePerCycle, hostValue, parseHostPrice, roomFreeNights } from '../../core/hosting.js';

const r = (daysOn, daysOff, extra = {}) => makeRoster({ daysOn, daysOff, anchor: '2026-12-07', ...extra });

test('host page: the room is free every night the host is not needed in town (BR-ROS-003)', () => {
  const roster = r(8, 6);
  const free = roomFreeNights(roster, '2026-12-07', 28);
  const needed = new Set(neededNights(roster, '2026-12-07', 28));
  free.forEach((isFree, i) => {
    const night = new Date(Date.UTC(2026, 11, 7 + i)).toISOString().slice(0, 10);
    assert.equal(isFree, !needed.has(night), night);
  });
  // 8 on: the first 7 nights free, the 8th is the fly-home night.
  assert.deepEqual(free.slice(0, 8), [true, true, true, true, true, true, true, false]);
});

test('host page: free nights per cycle match a full cycle of dates', () => {
  for (const [on, off] of [[14, 7], [8, 6], [7, 7], [14, 14], [21, 7]]) {
    for (const flags of [{}, { fliesHomeLastDay: false }, { fliesOutFirstDay: false }]) {
      const roster = r(on, off, flags);
      const cycle = on + off;
      const { free } = freePerCycle(roster);
      assert.equal(free, roomFreeNights(roster, '2026-12-07', cycle).filter(Boolean).length, `${on}:${off} ${JSON.stringify(flags)}`);
    }
  }
  assert.deepEqual(freePerCycle(r(14, 7)), { free: 13, cycle: 21 });
});

test('host page: only a whole weekly price from 1 to 5000 counts', () => {
  assert.equal(parseHostPrice('300'), 300);
  assert.equal(parseHostPrice(' 45 '), 45);
  for (const bad of ['', '0', '-5', '12.5', 'abc', '5001', null, undefined]) assert.equal(parseHostPrice(bad), null, String(bad));
});

test('host page: money only from the price the host types (BR-TRU-006)', () => {
  assert.deepEqual(hostValue({ free: 13, cycle: 21 }, null), {
    big: '13', unit: 'empty nights every 21 days', nights: 'Your room is empty 13 of every 21 nights while you’re on site.',
  });
  const withPrice = hostValue({ free: 13, cycle: 21 }, 300);
  assert.equal(withPrice.big, '$15,600');
  assert.equal(withPrice.unit, 'a year at $300 a week');
  assert.equal(hostValue({ free: 0, cycle: 14 }, 300).big, '0');
});

// For hosts (host.html, Maxi 3 Dec 2026): what a host's own roster says about their room. The
// room is free every night the host isn't needed in town (BR-ROS-003 read the other way round),
// and any money shown is worked out only from the price the host types (BR-TRU-006: no market
// figures of our own).
import { addDays } from './dates.js';
import { cycleLength, isNightNeeded } from './roster.js';

export const HOST_PRICE_MIN = 1;
export const HOST_PRICE_MAX = 5000;
export const WEEKS_PER_YEAR = 52;

// The nights the room is free from `from`, one entry per night: true when the host is on site.
export function roomFreeNights(roster, from, count) {
  return Array.from({ length: count }, (_, i) => !isNightNeeded(roster, addDays(from, i)));
}

// How many nights of one full cycle the room is free: "13 of every 21".
export function freePerCycle(roster) {
  const cycle = cycleLength(roster);
  return { free: roomFreeNights(roster, roster.anchor, cycle).filter(Boolean).length, cycle };
}

// A weekly price the host typed, or null when it isn't a whole number in range.
export function parseHostPrice(value) {
  const text = String(value ?? '').trim();
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n >= HOST_PRICE_MIN && n <= HOST_PRICE_MAX ? n : null;
}

export const formatMoney = (n) => `$${n.toLocaleString('en-AU')}`;

// What the calculator says. The big figure is the year at the host's own rent when they typed one,
// otherwise the nights; the line under it always says the nights in words.
export function hostValue({ free, cycle }, price) {
  const nights = free === 0
    ? 'Your roster keeps you home every night, so there are no nights to share.'
    : `Your room is empty ${free} of every ${cycle} nights while you’re on site.`;
  if (free === 0 || price == null) return { big: String(free), unit: `empty nights every ${cycle} days`, nights };
  return { big: formatMoney(price * WEEKS_PER_YEAR), unit: `a year at ${formatMoney(price)} a week`, nights };
}

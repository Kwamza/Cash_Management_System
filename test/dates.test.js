import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { dayLabel, monthLabel, shortDate, shortMonthLabel } from '../src/lib/dates.js';

/**
 * These format for display only, but they must agree with derive.js about which
 * local day a UTC timestamp falls in — the Ledger groups by `dayKey` and then
 * labels the group with `dayLabel`, so a mismatch would put a heading on the
 * wrong set of rows.
 */
describe('date labels', () => {
  it('labels a day in local time, not UTC', () => {
    // 01:30 local on 1 July at UTC+2 is 23:30 UTC on 30 June.
    const lateNight = new Date(2026, 6, 1, 1, 30).toISOString();
    assert.match(dayLabel(lateNight), /1 July/);
    assert.doesNotMatch(dayLabel(lateNight), /30 June/);
  });

  it('formats a short date', () => {
    assert.equal(shortDate(new Date(2026, 6, 25, 12).toISOString()), '25 Jul');
  });

  it('formats a month key', () => {
    assert.equal(monthLabel('2026-07'), 'July 2026');
    assert.equal(monthLabel('2026-01'), 'January 2026');
  });

  it('shortens a month key, with the year only when asked', () => {
    assert.equal(shortMonthLabel('2026-07', false), 'Jul');
    assert.equal(shortMonthLabel('2025-12', true), 'Dec 2025');
  });
});

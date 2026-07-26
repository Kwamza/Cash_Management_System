/** Display formatting for dates. All of it works in local time, like derive.js. */

import { dayKey } from '../data/derive.js';

/** "Friday 25 July" — the day heading in the Ledger. */
export function dayLabel(iso) {
  return new Date(iso).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

/** "25 Jul" — compact, for "owing since". */
export function shortDate(iso) {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** "July 2026" from a "2026-07" month key. */
export function monthLabel(month) {
  const [year, index] = month.split('-');
  const name = new Date(Number(year), Number(index) - 1, 1).toLocaleString('en', { month: 'long' });
  return `${name} ${year}`;
}

/** "July" — for the month chips, where the year is usually redundant. */
export function shortMonthLabel(month, showYear) {
  const [year, index] = month.split('-');
  const name = new Date(Number(year), Number(index) - 1, 1).toLocaleString('en', { month: 'short' });
  return showYear ? `${name} ${year}` : name;
}

/**
 * "2026-07-26 14:03:11" — the export's Date column.
 *
 * Matches the archive, which stored timestamps as text in exactly this shape
 * rather than as Excel date cells. Keeping it text is not only continuity: a
 * real date cell is an Excel serial, and SheetJS converts a JS `Date` into one
 * through a UTC/local step that shifts the value by the offset. An hour-shifted
 * timestamp would be a quiet corruption in a ledger that already stores UTC and
 * buckets in local time.
 *
 * The date half comes from `dayKey`, the same function that decides which sheet
 * the row lands on, so a row can never be dated one day and filed under another.
 */
export function exportTimestamp(iso) {
  const d = new Date(iso);
  const time = [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
  return `${dayKey(d)} ${time}`;
}

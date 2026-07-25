/** Display formatting for dates. All of it works in local time, like derive.js. */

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

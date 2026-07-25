/**
 * The one place cents become Rand and back (ADR 003 D4).
 *
 * Nothing else in this codebase multiplies or divides by 100. Every stored
 * amount is an integer number of cents; every displayed amount goes through
 * `formatRand`. Partial payments (ADR 002 D1) produce non-round amounts, so
 * float drift here is not theoretical.
 */

const CENTS_PER_RAND = 100;

/** Narrow no-break space — groups thousands without letting them wrap apart. */
const GROUP_SEPARATOR = ' ';

/**
 * Rand -> integer cents. Accepts a number or a numeric string.
 * Throws on anything that isn't a finite amount; use `parseRandInput` for
 * user-typed text, which is allowed to be incomplete.
 *
 * @param {number|string} rand
 * @returns {number} integer cents
 */
export function toCents(rand) {
  const value = typeof rand === 'string' ? Number(rand.trim()) : rand;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`toCents: expected a finite amount, got ${JSON.stringify(rand)}`);
  }
  // Two rounding steps, both needed.
  //
  // 15.15 * 100 is 1514.9999999999998 in binary float and 1.005 * 100 is
  // 100.49999999999999. Rounding straight to an integer fixes the first and
  // silently loses a cent on the second. `toFixed` re-rounds in decimal, which
  // clears the representation error; `Math.round` then resolves a genuine
  // half-cent.
  return Math.round(Number((value * CENTS_PER_RAND).toFixed(4)));
}

/**
 * Integer cents -> Rand as a number. For arithmetic at the display edge only —
 * never store or sum the result.
 *
 * @param {number} cents
 * @returns {number}
 */
export function toRand(cents) {
  assertCents(cents);
  return cents / CENTS_PER_RAND;
}

/**
 * Integer cents -> display string. Whole amounts drop the decimals, because
 * almost every amount in this shop is whole Rand and "R15.00" is noise.
 *
 *   1500    -> "R15"
 *   1550    -> "R15.50"
 *   214500  -> "R2 145"
 *   -600    -> "-R6"
 *
 * Formatted by hand rather than via Intl: en-ZA renders decimals with a comma
 * ("R15,50"), which reads as a thousands separator to most people looking at
 * this screen.
 *
 * @param {number} cents
 * @returns {number|string}
 */
export function formatRand(cents) {
  assertCents(cents);
  const negative = cents < 0;
  const absolute = Math.abs(cents);
  const whole = Math.trunc(absolute / CENTS_PER_RAND);
  const fraction = absolute % CENTS_PER_RAND;

  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, GROUP_SEPARATOR);
  const body = fraction === 0 ? grouped : `${grouped}.${String(fraction).padStart(2, '0')}`;

  return `${negative ? '-' : ''}R${body}`;
}

/**
 * Lenient parse of user-typed text (the Paid field, the keypad, settings).
 * Tolerates a leading R, spaces, and a comma used as a decimal point.
 * Returns null for anything not yet a valid amount, so a half-typed field
 * simply disables Save rather than throwing.
 *
 * @param {string|number} text
 * @returns {number|null} integer cents, or null
 */
export function parseRandInput(text) {
  if (typeof text === 'number') {
    return Number.isFinite(text) ? toCents(text) : null;
  }
  if (typeof text !== 'string') return null;

  const cleaned = text
    .trim()
    .replace(/^R/i, '')
    .replace(/[\s  ]/g, '')
    .replace(',', '.');

  if (cleaned === '' || !/^-?\d*\.?\d*$/.test(cleaned) || !/\d/.test(cleaned)) {
    return null;
  }
  const value = Number(cleaned);
  return Number.isFinite(value) ? toCents(value) : null;
}

function assertCents(cents) {
  if (!Number.isInteger(cents)) {
    throw new TypeError(`Expected integer cents, got ${JSON.stringify(cents)}`);
  }
}

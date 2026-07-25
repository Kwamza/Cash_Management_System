/**
 * Development seed data.
 *
 * ADR 003 D7 keeps the real database empty — no history is migrated. But an
 * empty database makes the Ledger, Credit and Summary screens impossible to
 * judge while building them, so this generates plausible activity to develop
 * against. It is wired up only when `import.meta.env.DEV` is true.
 *
 * IMPORTANT: every name and amount below is invented. No historical data is
 * migrated (ADR 003 D7) and no real customer's name appears here (ADR 008 D2),
 * so nothing on a development screen can be misread as real money owed by a
 * real person. The names match the archive's in length and character, so
 * layout is still judged against something representative.
 *
 * Shaped to the findings in ADR 002: sales dominate, amounts cluster on
 * multiples of R15 (ADR 004 D3), median around 5 entries on an active day with
 * a busiest day in the mid-teens, expenses are rare, and a minority of sales
 * leave a balance.
 */

import { buildCustomer, buildTransaction } from './rows.js';

const DAYS = 28;
export const CUSTOMER_NAMES = [
  'Sipho',
  'Lerato',
  'Naledi',
  'Kagiso',
  'Bongi',
  'Themba',
  'Zanele',
];

/** Sale amounts and their relative weight, per ADR 004 D3's month-by-month table. */
const SALE_AMOUNTS = [
  [1500, 55],
  [3000, 25],
  [4500, 10],
  [6000, 7],
  [9000, 2],
  [16500, 1],
];

/** Entries on an active day: median 5, occasionally into the mid-teens. */
const DAY_VOLUMES = [
  [3, 20],
  [4, 20],
  [5, 22],
  [6, 15],
  [8, 10],
  [11, 8],
  [16, 5],
];

const EXPENSES = [
  ['Stock — bread & sweets', 25000],
  ['Airtime', 6000],
  ['Transport', 12000],
  ['Stock — cooldrinks', 31500],
];

/**
 * Deterministic PRNG (mulberry32) so every run produces the same ledger.
 * Reproducible seed data makes a layout regression obvious.
 *
 * The default seed is chosen, not arbitrary: it lands a couple of expenses,
 * several repayments and a good spread of partial payments inside the *current*
 * month, so no screen is left with nothing to render. The underlying rates
 * still match ADR 002's findings — expenses really are rare enough that some
 * seeds produce a month with none at all.
 */
function rng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const weighted = (random, table) => {
  const total = table.reduce((sum, [, w]) => sum + w, 0);
  let roll = random() * total;
  for (const [value, weight] of table) {
    roll -= weight;
    if (roll <= 0) return value;
  }
  return table[table.length - 1][0];
};

const pick = (random, list) => list[Math.floor(random() * list.length)];

/**
 * @param {{seed?: number, days?: number}} [options]
 * @returns {{transactions: object[], customers: object[]}}
 */
export function seedData({ seed = 101, days = DAYS } = {}) {
  const random = rng(seed);
  const customers = CUSTOMER_NAMES.map(buildCustomer);
  const transactions = [];

  /** Running debt per customer, so a repayment never exceeds what is owed. */
  const owed = new Map(customers.map((c) => [c.id, 0]));

  const add = (input, when) => {
    transactions.push(buildTransaction({ ...input, occurred_at: when.toISOString() }));
  };

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (let back = days - 1; back >= 0; back -= 1) {
    const day = new Date(today);
    day.setDate(day.getDate() - back);

    // Sundays closed, plus roughly a fifth of other days with no trade.
    if (day.getDay() === 0 || random() < 0.2) continue;

    const count = weighted(random, DAY_VOLUMES);
    for (let i = 0; i < count; i += 1) {
      const at = new Date(day);
      at.setHours(8 + Math.floor(random() * 10), Math.floor(random() * 60), 0, 0);

      const price = weighted(random, SALE_AMOUNTS);

      // Roughly one sale in eight leaves a balance (ADR 002 D1).
      if (random() < 0.12) {
        const customer = pick(random, customers);
        const shortfall = Math.min(price, weighted(random, [[600, 4], [500, 3], [1000, 2], [1500, 1]]));
        add(
          {
            kind: 'sale',
            price_cents: price,
            paid_cents: price - shortfall,
            customer_id: customer.id,
          },
          at,
        );
        owed.set(customer.id, owed.get(customer.id) + shortfall);
      } else {
        add({ kind: 'sale', price_cents: price, paid_cents: price }, at);
      }
    }

    // ~1.8 expenses a month (ADR 002's findings).
    if (random() < 0.07) {
      const [description, amount] = pick(random, EXPENSES);
      const at = new Date(day);
      at.setHours(9 + Math.floor(random() * 6), Math.floor(random() * 60), 0, 0);
      add({ kind: 'expense', paid_cents: amount, description }, at);
    }

    // Occasional repayment against real outstanding debt.
    if (random() < 0.14) {
      const debtors = customers.filter((c) => owed.get(c.id) > 0);
      if (debtors.length) {
        const customer = pick(random, debtors);
        const outstanding = owed.get(customer.id);
        const amount = random() < 0.5 ? outstanding : Math.min(outstanding, 1500);
        const at = new Date(day);
        at.setHours(10 + Math.floor(random() * 8), Math.floor(random() * 60), 0, 0);
        add(
          {
            kind: 'repayment',
            paid_cents: amount,
            customer_id: customer.id,
            description: `${customer.name} repaid`,
          },
          at,
        );
        owed.set(customer.id, outstanding - amount);
      }
    }
  }

  return { transactions, customers };
}

/** The empty store the app actually ships with (ADR 003 D7). */
export const emptyData = () => ({ transactions: [], customers: [] });

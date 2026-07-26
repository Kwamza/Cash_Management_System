import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  customerBalances,
  dayKey,
  expenseCents,
  incomeCents,
  monthKey,
  owedOf,
  summarise,
  totalOwedCents,
} from '../src/data/derive.js';
import { CUSTOMER_NAMES } from '../src/data/seed.js';
import {
  buildCustomer,
  buildReversal,
  buildTransaction,
  validateEdited,
} from '../src/data/rows.js';

const at = (iso) => new Date(iso).toISOString();

describe('owedOf', () => {
  it('is the shortfall on a partial payment', () => {
    // ADR 002 D1's worked example: R15 item, R9 handed over.
    assert.equal(owedOf(1500, 900), 600);
  });

  it('floors at zero, because overpayment is change given not credit', () => {
    assert.equal(owedOf(1500, 2000), 0);
  });
});

describe('transaction invariants (ADR 002 D5)', () => {
  it('refuses a sale with a balance and no customer', () => {
    assert.throws(
      () => buildTransaction({ kind: 'sale', price_cents: 1500, paid_cents: 900 }),
      /needs a customer/,
    );
  });

  it('allows a fully paid sale with no customer', () => {
    const tx = buildTransaction({ kind: 'sale', price_cents: 1500, paid_cents: 1500 });
    assert.equal(tx.customer_id, null);
  });

  it('drops the customer when a sale turns out to be fully paid', () => {
    const tx = buildTransaction({
      kind: 'sale',
      price_cents: 1500,
      paid_cents: 1500,
      customer_id: 'someone',
    });
    assert.equal(tx.customer_id, null);
  });

  it('applies the same customer rule on create and on edit (ADR 008 D1)', () => {
    // The defect this closes: creating nulled the customer, editing did not,
    // leaving two rows in identical states holding different data.
    const created = buildTransaction({
      kind: 'sale',
      price_cents: 1500,
      paid_cents: 1500,
      customer_id: 'someone',
    });
    const editedToFullyPaid = validateEdited({
      kind: 'sale',
      price_cents: 1500,
      paid_cents: 1500,
      customer_id: 'someone',
    });
    assert.equal(created.customer_id, editedToFullyPaid.customer_id);
    assert.equal(editedToFullyPaid.customer_id, null);
  });

  it('records only the money kept when a customer overpays (ADR 002 D1)', () => {
    // R20 handed over for a R15 item: R5 goes back across the counter.
    // Storing 2000 would inflate income above what was taken, and would put the
    // Summary at odds with the export, which writes the price (plan §4.1).
    const tx = buildTransaction({ kind: 'sale', price_cents: 1500, paid_cents: 2000 });
    assert.equal(tx.paid_cents, 1500);
    assert.equal(incomeCents(tx), 1500);
    assert.equal(tx.customer_id, null, 'overpayment is change, never credit');
  });

  it('clamps an overpayment on the edit path too', () => {
    const tx = validateEdited({ kind: 'sale', price_cents: 1500, paid_cents: 2000, customer_id: null });
    assert.equal(tx.paid_cents, 1500);
  });

  it('still demands a customer when an edit leaves a balance', () => {
    assert.throws(
      () => validateEdited({ kind: 'sale', price_cents: 1500, paid_cents: 900, customer_id: null }),
      /needs a customer/,
    );
  });

  it('refuses a repayment with no customer', () => {
    assert.throws(() => buildTransaction({ kind: 'repayment', paid_cents: 600 }), /needs a customer/);
  });

  it('refuses non-integer cents', () => {
    assert.throws(
      () => buildTransaction({ kind: 'expense', paid_cents: 15.5 }),
      /integer cents/,
    );
  });
});

describe('income and expense', () => {
  const sale = buildTransaction({ kind: 'sale', price_cents: 1500, paid_cents: 1500 });
  const expense = buildTransaction({ kind: 'expense', paid_cents: 25000 });
  const repayment = buildTransaction({
    kind: 'repayment',
    paid_cents: 600,
    customer_id: 'c1',
  });

  it('counts cash actually received', () => {
    assert.equal(incomeCents(sale), 1500);
    assert.equal(incomeCents(expense), 0);
  });

  it('counts a repayment as income without double counting the sale', () => {
    // R15 sold for R9 now: income 900. R6 repaid later: income 600. Total 1500.
    const partial = buildTransaction({
      kind: 'sale',
      price_cents: 1500,
      paid_cents: 900,
      customer_id: 'c1',
    });
    assert.equal(incomeCents(partial) + incomeCents(repayment), 1500);
  });

  it('counts expenses separately', () => {
    assert.equal(expenseCents(expense), 25000);
    assert.equal(expenseCents(sale), 0);
  });
});

describe('reversals', () => {
  it('records what it reverses', () => {
    const sale = buildTransaction({
      kind: 'sale',
      price_cents: 1500,
      paid_cents: 900,
      customer_id: 'c1',
    });
    const reversal = buildReversal(sale);
    assert.equal(reversal.reverses_id, sale.id);
    assert.equal(reversal.reverses_kind, 'sale');
  });

  it('nets a sale to nothing', () => {
    const sale = buildTransaction({
      kind: 'sale',
      price_cents: 1500,
      paid_cents: 900,
      customer_id: 'c1',
    });
    assert.equal(summarise([sale, buildReversal(sale)]).incomeCents, 0);
  });

  it('nets an expense to nothing', () => {
    const expense = buildTransaction({ kind: 'expense', paid_cents: 25000 });
    assert.equal(summarise([expense, buildReversal(expense)]).expenseCents, 0);
  });

  it('nets a repayment to nothing', () => {
    const repayment = buildTransaction({
      kind: 'repayment',
      paid_cents: 600,
      customer_id: 'c1',
    });
    assert.equal(summarise([repayment, buildReversal(repayment)]).incomeCents, 0);
  });

  it('does not count a reversed sale as a sale', () => {
    // Otherwise Summary reports "1 sale" beside the R0 income it nets to.
    const sale = buildTransaction({ kind: 'sale', price_cents: 1500, paid_cents: 1500 });
    assert.equal(summarise([sale]).saleCount, 1);
    assert.equal(summarise([sale, buildReversal(sale)]).saleCount, 0);
  });

  it('will not reverse a reversal', () => {
    const expense = buildTransaction({ kind: 'expense', paid_cents: 100 });
    assert.throws(() => buildReversal(buildReversal(expense)), /Cannot reverse a reversal/);
  });
});

describe('day and month keys are local time', () => {
  // Timestamps are stored UTC. At UTC+2 (the shop's zone) a sale at 01:30 local
  // on the 1st carries a UTC date of the previous day, so slicing the ISO
  // string would put it in the wrong day *and* the wrong month.
  const lateNight = new Date(2026, 6, 1, 1, 30).toISOString();
  const nextMorning = new Date(2026, 6, 1, 8, 0).toISOString();

  it('puts both timestamps on the same local day', () => {
    assert.equal(dayKey(lateNight), dayKey(nextMorning));
  });

  it('derives the month from the day, so the two cannot disagree', () => {
    assert.equal(monthKey(lateNight), dayKey(lateNight).slice(0, 7));
  });

  it('counts one active day, not two', () => {
    const rows = [
      buildTransaction({
        kind: 'sale',
        price_cents: 1500,
        paid_cents: 1500,
        occurred_at: lateNight,
      }),
      buildTransaction({
        kind: 'sale',
        price_cents: 1500,
        paid_cents: 1500,
        occurred_at: nextMorning,
      }),
    ];
    assert.equal(summarise(rows).activeDays, 1);
  });
});

describe('summarise', () => {
  it('ignores soft-deleted rows', () => {
    const kept = buildTransaction({ kind: 'sale', price_cents: 1500, paid_cents: 1500 });
    const removed = {
      ...buildTransaction({ kind: 'sale', price_cents: 6000, paid_cents: 6000 }),
      deleted_at: at('2026-07-25T10:00:00Z'),
    };
    assert.equal(summarise([kept, removed]).incomeCents, 1500);
  });

  it('computes profit as income less expenses', () => {
    const rows = [
      buildTransaction({ kind: 'sale', price_cents: 1500, paid_cents: 1500 }),
      buildTransaction({ kind: 'sale', price_cents: 3000, paid_cents: 3000 }),
      buildTransaction({ kind: 'expense', paid_cents: 1000 }),
    ];
    const summary = summarise(rows);
    assert.equal(summary.incomeCents, 4500);
    assert.equal(summary.expenseCents, 1000);
    assert.equal(summary.profitCents, 3500);
    assert.equal(summary.saleCount, 2);
  });
});

describe('ADR 009 — a correction is reported in the month it was written', () => {
  /** What `monthSummary` does: filter to the month, then summarise. */
  const forMonth = (rows, month) =>
    summarise(rows.filter((tx) => monthKey(tx.occurred_at) === month));

  const on = (month, day, hour = 12) => new Date(2026, month - 1, day, hour).toISOString();

  /** A June credit sale, reversed in July — the case that exposed the defect. */
  const acrossMonths = () => {
    const sale = buildTransaction({
      kind: 'sale',
      price_cents: 1500,
      paid_cents: 900,
      customer_id: 'c1',
      occurred_at: on(6, 15),
    });
    return [sale, { ...buildReversal(sale), occurred_at: on(7, 8) }];
  };

  it('leaves the sale on the month it happened, and the correction on its own', () => {
    const rows = acrossMonths();
    assert.equal(forMonth(rows, '2026-06').saleCount, 1);
    assert.equal(forMonth(rows, '2026-07').saleCount, -1);
  });

  it('nets to no sale at all across the two months', () => {
    // The property that was broken. `saleCount` used to drop the sale from its
    // own month using a set built from that month's rows — which cannot see a
    // reversal written in July — so the voided sale was counted once and never
    // taken back. Summing every month reported 1 sale that did not happen.
    const rows = acrossMonths();
    const total = ['2026-06', '2026-07'].reduce((sum, m) => sum + forMonth(rows, m).saleCount, 0);
    assert.equal(total, 0);
  });

  it('books the money the same way, so the count and the figures agree', () => {
    const rows = acrossMonths();
    const june = forMonth(rows, '2026-06');
    const july = forMonth(rows, '2026-07');

    assert.deepEqual(
      [june.saleCount, june.incomeCents, june.creditGivenCents],
      [1, 900, 600],
    );
    assert.deepEqual(
      [july.saleCount, july.incomeCents, july.creditGivenCents],
      [-1, -900, -600],
    );
  });

  it('still nets to zero inside one month, as it always did', () => {
    // The Phase 1 review's fix, which was correct for this case and only this
    // case. It must keep working.
    const sale = buildTransaction({
      kind: 'sale',
      price_cents: 1500,
      paid_cents: 1500,
      occurred_at: on(7, 5),
    });
    const rows = [sale, { ...buildReversal(sale), occurred_at: on(7, 6) }];
    const july = forMonth(rows, '2026-07');
    assert.equal(july.saleCount, 0);
    assert.equal(july.incomeCents, 0);
  });

  it('does not count a day on which only a correction was written', () => {
    // ADR 009 D2 — a reversal is bookkeeping, not trading.
    const rows = acrossMonths();
    assert.equal(forMonth(rows, '2026-07').activeDays, 0);
  });

  it('still counts the day a later-reversed sale was made', () => {
    // That day *was* traded. The correction is booked later, not backdated.
    const rows = acrossMonths();
    assert.equal(forMonth(rows, '2026-06').activeDays, 1);
  });

  it('keeps counting a day that carried real trade as well as a correction', () => {
    const sale = buildTransaction({
      kind: 'sale',
      price_cents: 1500,
      paid_cents: 1500,
      occurred_at: on(7, 5),
    });
    const expense = buildTransaction({ kind: 'expense', paid_cents: 500, occurred_at: on(7, 9) });
    const rows = [sale, expense, { ...buildReversal(sale), occurred_at: on(7, 9) }];

    // The 5th traded, and so did the 9th — the reversal sharing the 9th with an
    // expense must not remove it.
    assert.equal(forMonth(rows, '2026-07').activeDays, 2);
  });
});

describe('customerBalances (ADR 002 D6 — FIFO, oldest debt first)', () => {
  const sipho = buildCustomer('Sipho');
  const lerato = buildCustomer('Lerato');
  const customers = [sipho, lerato];

  const debt = (customer, price, paid, when) =>
    buildTransaction({
      kind: 'sale',
      price_cents: price,
      paid_cents: paid,
      customer_id: customer.id,
      occurred_at: at(when),
    });

  const repay = (customer, amount, when) =>
    buildTransaction({
      kind: 'repayment',
      paid_cents: amount,
      customer_id: customer.id,
      occurred_at: at(when),
    });

  it('sums outstanding debt per customer', () => {
    const rows = [
      debt(sipho, 1500, 900, '2026-07-01T09:00:00Z'), // owes 600
      debt(sipho, 3000, 2000, '2026-07-05T09:00:00Z'), // owes 1000
      debt(lerato, 1500, 1000, '2026-07-03T09:00:00Z'), // owes 500
    ];
    const balances = customerBalances(rows, customers);
    assert.deepEqual(
      balances.map((b) => [b.name, b.balanceCents]),
      [
        ['Sipho', 1600],
        ['Lerato', 500],
      ],
    );
  });

  it('applies a repayment to the oldest debt first', () => {
    const rows = [
      debt(sipho, 1500, 900, '2026-07-01T09:00:00Z'), // owes 600
      debt(sipho, 3000, 2000, '2026-07-05T09:00:00Z'), // owes 1000
      repay(sipho, 600, '2026-07-06T09:00:00Z'),
    ];
    const [balance] = customerBalances(rows, customers);
    assert.equal(balance.balanceCents, 1000);
    // The July 1st debt is cleared, so "owing since" moves to the 5th.
    assert.equal(balance.oldestUnpaidAt, at('2026-07-05T09:00:00Z'));
  });

  it('drops a customer once settled', () => {
    const rows = [
      debt(sipho, 1500, 900, '2026-07-01T09:00:00Z'),
      repay(sipho, 600, '2026-07-02T09:00:00Z'),
    ];
    assert.deepEqual(customerBalances(rows, customers), []);
  });

  it('ignores overpayment rather than creating negative debt', () => {
    const rows = [
      debt(sipho, 1500, 900, '2026-07-01T09:00:00Z'), // owes 600
      repay(sipho, 2000, '2026-07-02T09:00:00Z'),
    ];
    assert.deepEqual(customerBalances(rows, customers), []);
    assert.equal(totalOwedCents(rows, customers), 0);
  });

  it('treats a reversed sale as never having happened', () => {
    const sale = debt(sipho, 1500, 900, '2026-07-01T09:00:00Z');
    assert.equal(totalOwedCents([sale], customers), 600);
    assert.equal(totalOwedCents([sale, buildReversal(sale)], customers), 0);
  });

  it('restores the debt when a repayment is reversed', () => {
    const sale = debt(sipho, 1500, 900, '2026-07-01T09:00:00Z');
    const repayment = repay(sipho, 600, '2026-07-02T09:00:00Z');
    assert.equal(totalOwedCents([sale, repayment], customers), 0);
    assert.equal(totalOwedCents([sale, repayment, buildReversal(repayment)], customers), 600);
  });

  it('excludes soft-deleted rows', () => {
    const sale = debt(sipho, 1500, 900, '2026-07-01T09:00:00Z');
    const deleted = { ...sale, deleted_at: at('2026-07-02T09:00:00Z') };
    assert.equal(totalOwedCents([deleted], customers), 0);
  });
});

describe('customer name matching (ADR 001 D3)', () => {
  it('normalises the case and whitespace defect from the archive', () => {
    // The old program matched names by case-sensitive equality, so one customer
    // typed two ways became two debtors and their balance was split.
    assert.equal(buildCustomer('Sipho').name_key, buildCustomer(' sipho ').name_key);
    assert.equal(buildCustomer('Sipho').name, 'Sipho', 'display name keeps what was typed');
  });
});

describe('seed data (ADR 008 D2)', () => {
  /**
   * Every seed name is invented. This used to be checked against a list of the
   * real customers' names, but those were erased from the repository along with
   * the outstanding balances (ADR 003 D7) — so the guard is now that this set is
   * fixed, and any change to it has to be a deliberate, visible edit.
   */
  const INVENTED = ['Sipho', 'Lerato', 'Naledi', 'Kagiso', 'Bongi', 'Themba', 'Zanele'];

  it('uses the invented set, so a real name cannot drift in unnoticed', () => {
    assert.deepEqual(CUSTOMER_NAMES, INVENTED);
  });

  it('keeps names archive-like in length, so layout stays representative', () => {
    for (const name of CUSTOMER_NAMES) {
      assert.ok(
        name.length >= 4 && name.length <= 7,
        `${name} is ${name.length} characters; the archive names are 4–6`,
      );
    }
  });
});

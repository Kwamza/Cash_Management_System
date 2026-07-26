/**
 * Everything computed from the transaction log.
 *
 * Balances are derived here, never stored (implementation plan §3.4). ADR 005
 * D4 lets any entry be edited or deleted, so a cached balance would go stale
 * the moment a sale's paid amount changed.
 *
 * Shared by every repository implementation, so swapping in-memory for Dexie
 * in Phase 4 cannot change what a balance means.
 */

/**
 * @typedef {'sale'|'expense'|'repayment'|'reversal'} TransactionKind
 *
 * @typedef {object} Transaction
 * @property {string} id
 * @property {string} occurred_at        ISO 8601, UTC
 * @property {TransactionKind} kind
 * @property {string} description
 * @property {number|null} price_cents   sale: item price. otherwise null
 * @property {number} paid_cents         cash that actually moved
 * @property {string|null} customer_id
 * @property {string|null} reverses_id   reversal only
 * @property {TransactionKind|null} reverses_kind  reversal only
 * @property {string} recorded_by
 * @property {string} created_at
 * @property {string} updated_at
 * @property {string|null} deleted_at
 */

/**
 * Day key in *local* time, e.g. "2026-07-01".
 *
 * Deliberately not `occurred_at.slice(0, 10)`: timestamps are stored in UTC and
 * the shop is at UTC+2, so a sale recorded at 01:00 on the 1st carries a UTC
 * date of the previous day.
 *
 * @param {string|Date} when
 * @returns {string}
 */
export function dayKey(when) {
  const d = when instanceof Date ? when : new Date(when);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}

/**
 * Month key in local time, e.g. "2026-07".
 *
 * Derived from `dayKey` rather than computed separately, so the two can never
 * disagree about which local day a timestamp falls in.
 *
 * @param {string|Date} when
 * @returns {string}
 */
export function monthKey(when) {
  return dayKey(when).slice(0, 7);
}

/**
 * Shortfall on a sale. Floors at zero: an overpayment is change given, not
 * credit to the customer (ADR 002 D1), so a negative balance is
 * unrepresentable by construction.
 */
export function owedOf(priceCents, paidCents) {
  return Math.max(0, (priceCents ?? 0) - paidCents);
}

/** Shortfall on a sale row. Zero for every other kind. */
export function owedCents(tx) {
  return tx.kind === 'sale' ? owedOf(tx.price_cents, tx.paid_cents) : 0;
}

/**
 * Cash received. A repayment counts as income — the sale it settles only
 * recorded the cash taken at the time, so there is no double count. This is
 * the same rule the Excel export uses for the Income column (plan §4.1), which
 * is what lets the Summary figures and the spreadsheet totals reconcile.
 */
export function incomeCents(tx) {
  if (tx.kind === 'sale' || tx.kind === 'repayment') return tx.paid_cents;
  if (tx.kind === 'reversal' && (tx.reverses_kind === 'sale' || tx.reverses_kind === 'repayment')) {
    return tx.paid_cents;
  }
  return 0;
}

/** Cash paid out. */
export function expenseCents(tx) {
  if (tx.kind === 'expense') return tx.paid_cents;
  if (tx.kind === 'reversal' && tx.reverses_kind === 'expense') return tx.paid_cents;
  return 0;
}

/**
 * Debt handed out — the shortfall on a sale the customer did not pay for.
 *
 * The reversal case is the subtle one, and the reason this is a function rather
 * than an inline `owedCents`. A reversal holds a *negated snapshot* of its
 * source, so for a sale of price P paid p it stores `price_cents = -P` and
 * `paid_cents = -p`. Passing that straight to `owedCents` gives `max(0, -P + p)`,
 * which is **0**, not the `-(P - p)` needed to cancel the source row. The Loan
 * column would keep a reversed sale's debt while the Credit tab correctly showed
 * none, and the two would disagree silently. Negating the pair back before
 * taking the shortfall is what avoids that; `test/exportRows.test.js` pins it.
 */
export function creditGivenCents(tx) {
  if (tx.kind === 'sale') return owedCents(tx);
  if (tx.kind === 'reversal' && tx.reverses_kind === 'sale') {
    return -owedOf(-tx.price_cents, -tx.paid_cents);
  }
  return 0;
}

/**
 * Cash received against debt already outstanding.
 *
 * A reversed repayment needs no negation of its own: the reversal's `paid_cents`
 * is already negative, so summing the pair cancels to zero.
 */
export function repaymentCents(tx) {
  if (tx.kind === 'repayment') return tx.paid_cents;
  if (tx.kind === 'reversal' && tx.reverses_kind === 'repayment') return tx.paid_cents;
  return 0;
}

/**
 * A row's contribution to the month's sale count (ADR 009 D1).
 *
 * Shaped like the money contributions above rather than like a filter, and for
 * the same reason: a reversal is reported in the month it was *written*, so its
 * −1 has to land on its own month rather than being subtracted from the month of
 * the sale it cancels.
 *
 * The previous version filtered out sales that some reversal cancelled, using a
 * set built from the rows it was handed. Within one month that is the same
 * answer. Across two it is not: a June sale reversed in July is invisible to
 * June, so June counted a sale that had been voided — while the money figures
 * had already booked the correction in July. ADR 009 picks the money figures'
 * policy and this makes the count follow it.
 */
export function saleTally(tx) {
  if (tx.kind === 'sale') return 1;
  if (tx.kind === 'reversal' && tx.reverses_kind === 'sale') return -1;
  return 0;
}

/**
 * The export's Loan column (implementation plan §4.1), which is what makes the
 * spreadsheet's totals mean something: `Σ Loan` over every sheet is the net
 * outstanding debt, and must equal the Credit tab's "Owed to you".
 *
 * It is exactly the two figures above, netted — debt handed out, less debt paid
 * back. Writing it that way rather than as its own set of per-kind cases is what
 * keeps the Summary screen and the spreadsheet honest with each other: the two
 * numbers the screen reports are the same two the column is built from, so they
 * cannot drift.
 */
export function loanCents(tx) {
  return creditGivenCents(tx) - repaymentCents(tx);
}

/** Rows that are live: not soft-deleted (ADR 005 D6). */
export function live(transactions) {
  return transactions.filter((tx) => !tx.deleted_at);
}

/** Ids of rows that some live reversal cancels out. */
export function reversedIds(transactions) {
  return new Set(live(transactions).filter((tx) => tx.reverses_id).map((tx) => tx.reverses_id));
}

/**
 * Month figures for the Home and Summary screens (ADR 002 D8).
 *
 * @param {Transaction[]} transactions already filtered to the period
 */
export function summarise(transactions) {
  const rows = live(transactions);
  const income = rows.reduce((sum, tx) => sum + incomeCents(tx), 0);
  const expenses = rows.reduce((sum, tx) => sum + expenseCents(tx), 0);
  return {
    incomeCents: income,
    expenseCents: expenses,
    profitCents: income - expenses,
    // Net of any reversals written this month (ADR 009 D1). Can go negative in
    // a month that holds corrections and little else, exactly as income can.
    saleCount: rows.reduce((sum, tx) => sum + saleTally(tx), 0),
    // Days the shop *traded* (ADR 009 D2). A reversal is bookkeeping, so a day
    // on which only corrections were written is not a trading day — and
    // counting it would understate the takings-per-day figure beside it.
    activeDays: new Set(
      rows.filter((tx) => tx.kind !== 'reversal').map((tx) => dayKey(tx.occurred_at)),
    ).size,
    // The two halves of the spreadsheet's Loan column, reported separately —
    // "R120 of credit given, R45 repaid" says something "R75 owed" does not.
    creditGivenCents: rows.reduce((sum, tx) => sum + creditGivenCents(tx), 0),
    repaymentsCents: rows.reduce((sum, tx) => sum + repaymentCents(tx), 0),
  };
}

/**
 * Outstanding balance per customer, oldest debt first (ADR 002 D6).
 *
 * The FIFO allocation is computed for display, not stored — the ADR only
 * requires that per-sale history stay derivable, which it does from here.
 *
 * @param {Transaction[]} transactions
 * @param {{id: string, name: string}[]} customers
 * @returns {{customerId: string, name: string, balanceCents: number,
 *            oldestUnpaidAt: string|null}[]} owing customers, largest first
 */
export function customerBalances(transactions, customers) {
  const rows = live(transactions).filter((tx) => tx.customer_id);
  const byCustomer = new Map();
  for (const tx of rows) {
    if (!byCustomer.has(tx.customer_id)) byCustomer.set(tx.customer_id, []);
    byCustomer.get(tx.customer_id).push(tx);
  }

  // Computed over every transaction, not just this customer's, so it agrees
  // with `summarise`.
  const reversed = reversedIds(transactions);

  return customers
    .map((customer) => {
      const own = (byCustomer.get(customer.id) ?? []).sort((a, b) =>
        a.occurred_at.localeCompare(b.occurred_at),
      );

      // Debts, oldest first. A reversed sale never happened.
      const debts = own
        .filter((tx) => tx.kind === 'sale' && !reversed.has(tx.id))
        .map((tx) => ({ at: tx.occurred_at, remaining: owedCents(tx) }))
        .filter((d) => d.remaining > 0);

      // Repayments net of any that were themselves reversed.
      let pot = own
        .filter((tx) => tx.kind === 'repayment' && !reversed.has(tx.id))
        .reduce((sum, tx) => sum + tx.paid_cents, 0);

      for (const debt of debts) {
        if (pot <= 0) break;
        const applied = Math.min(pot, debt.remaining);
        debt.remaining -= applied;
        pot -= applied;
      }
      // Any leftover `pot` is an overpayment; ignored, per ADR 002 D1's rule
      // that extra money is change given rather than credit.

      const outstanding = debts.filter((d) => d.remaining > 0);
      return {
        customerId: customer.id,
        name: customer.name,
        balanceCents: outstanding.reduce((sum, d) => sum + d.remaining, 0),
        oldestUnpaidAt: outstanding.length ? outstanding[0].at : null,
      };
    })
    .filter((c) => c.balanceCents > 0)
    .sort((a, b) => b.balanceCents - a.balanceCents);
}

/** Total owed across every customer — the Home screen's "Owed to you". */
export function totalOwedCents(transactions, customers) {
  return customerBalances(transactions, customers).reduce((sum, c) => sum + c.balanceCents, 0);
}

/**
 * The transaction log as spreadsheet rows (implementation plan §4).
 *
 * Pure: transactions and customers in, sheet data out. It knows nothing about
 * SheetJS or the browser, so the whole §4 mapping is testable in Node — see
 * `test/exportRows.test.js`. `src/lib/xlsx.js` is the only module that turns
 * this into a file.
 *
 * It sits beside `derive.js` and `rows.js` for the same reason those live
 * outside the repository implementations: the export is the app's backup
 * (ADR 005 D3), and what a row means must not depend on which storage engine
 * produced it.
 *
 * Output preserves the archive's layout — one worksheet per month, columns
 * `Date | Description | Expense | Income | Loan` (ADR 001 D5, ADR 003 D5) — so a
 * generated file and the 397 rows already in `transactions.xlsx` can sit
 * side by side.
 */

import { exportTimestamp, monthLabel } from '../lib/dates.js';
import { toRand } from '../lib/money.js';
import { expenseCents, incomeCents, live, loanCents, monthKey } from './derive.js';

/**
 * The header row.
 *
 * The archive spells it `Expence`. That misspelling is *not* preserved, unlike
 * `Purcase` below, and the split is deliberate: the header is structure, and a
 * column heading is the one thing in the file a reader is entitled to see
 * spelled correctly. The row values are history, and history is copied as it
 * was.
 */
export const COLUMNS = Object.freeze(['Date', 'Description', 'Expense', 'Income', 'Loan']);

/**
 * The archive's misspelling, kept on purpose (plan §4.1). Every fully-paid sale
 * in 14 months of history is described this way; correcting it here would make
 * the new rows sort and filter separately from the old ones.
 */
const PURCHASE = 'Purcase';

/**
 * Sheet name for a month key: "2026-07" -> "july 2026".
 *
 * Plan §4.2 said to reuse the archive's own sheet names for months that appear
 * in the data. That rule can never fire — ADR 003 D7 means no archive data is
 * ever imported, so every month exported is one this app recorded itself. Only
 * the plan's fallback applies, and it gains a year: the archive's names carry
 * none, so a second July would collide, and Excel requires sheet names to be
 * unique. The format stays inside Excel's 31-character limit and uses none of
 * its forbidden characters.
 */
export const sheetName = (month) => monthLabel(month).toLowerCase();

/**
 * Every live transaction as sheet data, oldest month first.
 *
 * @param {import('./derive.js').Transaction[]} transactions
 * @param {{id: string, name: string}[]} customers
 * @param {string} [emptyMonth] month key to use for the header-only sheet when
 *        there is nothing to export; defaults to the current month
 * @returns {{name: string, rows: Array<Array<string|number|null>>}[]}
 *          `rows[0]` is always the header
 */
export function exportSheets(transactions, customers, emptyMonth = monthKey(new Date())) {
  const rows = live(transactions);
  const names = new Map(customers.map((c) => [c.id, c.name]));

  // A reversal's description quotes the source row *as this file describes it*,
  // not as it is stored. The stored text is "Reversal — Sale", which would read
  // oddly beside the row the same sheet calls "Purcase".
  const describe = (tx) => describeRow(tx, names);
  const byId = new Map(rows.map((tx) => [tx.id, tx]));

  const months = new Map();
  for (const tx of rows) {
    const key = monthKey(tx.occurred_at);
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(tx);
  }

  // An Excel file with no worksheets will not open, so an empty ledger still
  // gets one sheet carrying just the header. The owner exports before the first
  // sale to check the flow works (plan §5 Phase 5's gate), which is exactly when
  // there is nothing to write.
  if (months.size === 0) return [{ name: sheetName(emptyMonth), rows: [[...COLUMNS]] }];

  return [...months.keys()]
    .sort()
    .map((month) => ({
      name: sheetName(month),
      rows: [
        [...COLUMNS],
        ...months
          .get(month)
          // A ledger reads forward, and the archive is ordered this way too.
          .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))
          .map((tx) => [
            exportTimestamp(tx.occurred_at),
            tx.kind === 'reversal' ? reversalDescription(tx, byId, describe) : describe(tx),
            cell(expenseCents(tx)),
            cell(incomeCents(tx)),
            cell(loanCents(tx)),
          ]),
      ],
    }));
}

/**
 * Plan §4.1's Description column.
 *
 * A sale carries a customer only while it owes something (ADR 008 D1), so
 * `customer_id` is exactly the test for whether this was a credit sale — no
 * amount comparison needed. An overpaid sale reads as an ordinary purchase
 * because `normaliseSale` has already clamped the extra away as change given.
 */
function describeRow(tx, names) {
  const who = names.get(tx.customer_id);
  if (tx.kind === 'sale') return tx.customer_id ? `${who ?? 'Unknown'} credit` : PURCHASE;
  if (tx.kind === 'repayment') return `${who ?? 'Unknown'} repaid`;
  return tx.description;
}

function reversalDescription(tx, byId, describe) {
  const source = byId.get(tx.reverses_id);
  // Falling back to the stored text rather than throwing: a reversal whose
  // source is missing is a broken pair, and the export's job at that point is
  // to get the data off the phone, not to be the thing that refuses.
  return `Reversal — ${source ? describe(source) : tx.description.replace(/^Reversal — /, '')}`;
}

/**
 * A money cell: Rand for a real amount, blank for nothing.
 *
 * Blank rather than zero because the archive omits empty cells entirely, and a
 * column of zeroes reads as "we counted and it was nothing" where the archive
 * says "this row has no such amount".
 *
 * `toRand` is the only division by 100 in the codebase (ADR 003 D4). A human
 * reads this file, so it holds Rand and not cents (plan §4.2).
 */
const cell = (cents) => (cents === 0 ? null : toRand(cents));

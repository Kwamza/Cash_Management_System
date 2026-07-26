import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { creditGivenCents, loanCents, repaymentCents, summarise } from '../src/data/derive.js';
import { COLUMNS, exportSheets, sheetName } from '../src/data/exportRows.js';
import { createMemoryRepository } from '../src/data/memoryRepository.js';
import { buildCustomer, buildReversal, buildTransaction } from '../src/data/rows.js';
import { seedData } from '../src/data/seed.js';

/**
 * The Excel export's row mapping (implementation plan §4).
 *
 * These run on the pure module, with no SheetJS and no browser — the file
 * itself is covered by test/xlsxExport.test.js.
 */

const DATE = 'Date';
const DESCRIPTION = 'Description';
const EXPENSE = 'Expense';
const INCOME = 'Income';
const LOAN = 'Loan';

const column = (name) => COLUMNS.indexOf(name);

/** A local-time timestamp on a known day, so month bucketing is unambiguous. */
const at = (day, hour = 12) => new Date(2026, 6, day, hour, 0, 0).toISOString();

const naledi = buildCustomer('Naledi');

/** The data rows of the one sheet these fixtures produce. */
function sheetFor(transactions, customers = [naledi]) {
  const sheets = exportSheets(transactions, customers);
  assert.equal(sheets.length, 1, 'fixture should produce exactly one sheet');
  return sheets[0];
}

const dataRows = (sheet) => sheet.rows.slice(1);

describe('the header row', () => {
  it('is the archive layout, with Expence corrected to Expense', () => {
    // ADR 001 D5, ADR 003 D5. The archive misspells the third column; that is
    // structure rather than history, so it is fixed here while `Purcase` — a
    // value written into 397 existing rows — is not.
    assert.deepEqual([...COLUMNS], [DATE, DESCRIPTION, EXPENSE, INCOME, LOAN]);
  });

  it('leads every sheet', () => {
    const sale = buildTransaction({ kind: 'sale', price_cents: 1500, paid_cents: 1500, occurred_at: at(3) });
    assert.deepEqual(sheetFor([sale]).rows[0], [...COLUMNS]);
  });
});

describe('sheet naming', () => {
  it('is the full lowercase month and the year', () => {
    assert.equal(sheetName('2026-07'), 'july 2026');
    assert.equal(sheetName('2026-01'), 'january 2026');
  });

  it('carries the year so a second July cannot collide', () => {
    // The archive's own sheets are bare month names, which works only because
    // it covers a single stretch. This app runs for years.
    assert.notEqual(sheetName('2026-07'), sheetName('2027-07'));
  });

  it('stays inside Excel limits', () => {
    for (const month of ['2026-09', '2026-12', '2030-02']) {
      assert.ok(sheetName(month).length <= 31);
      assert.doesNotMatch(sheetName(month), /[:\\/?*[\]]/);
    }
  });

  it('orders sheets oldest first, whatever order the rows arrive in', () => {
    const rows = [
      buildTransaction({ kind: 'expense', paid_cents: 500, occurred_at: new Date(2026, 8, 2).toISOString() }),
      buildTransaction({ kind: 'expense', paid_cents: 500, occurred_at: new Date(2026, 6, 2).toISOString() }),
      buildTransaction({ kind: 'expense', paid_cents: 500, occurred_at: new Date(2026, 7, 2).toISOString() }),
    ];
    assert.deepEqual(
      exportSheets(rows, []).map((s) => s.name),
      ['july 2026', 'august 2026', 'september 2026'],
    );
  });
});

describe('row mapping (plan §4.1)', () => {
  it('writes a fully paid sale as Purcase, with income and no loan', () => {
    const sale = buildTransaction({ kind: 'sale', price_cents: 1500, paid_cents: 1500, occurred_at: at(3) });
    const [row] = dataRows(sheetFor([sale]));

    assert.equal(row[column(DESCRIPTION)], 'Purcase');
    assert.equal(row[column(INCOME)], 15);
    assert.equal(row[column(LOAN)], null);
    assert.equal(row[column(EXPENSE)], null);
  });

  it('writes a partial sale as "<name> credit", income paid and loan owed', () => {
    // ADR 002 D1's worked example, and the shape of a credit row already in the
    // archive: Income 75 with Loan 15 on 2025-09-05.
    const sale = buildTransaction({
      kind: 'sale',
      price_cents: 1500,
      paid_cents: 900,
      customer_id: naledi.id,
      occurred_at: at(3),
    });
    const [row] = dataRows(sheetFor([sale]));

    assert.equal(row[column(DESCRIPTION)], 'Naledi credit');
    assert.equal(row[column(INCOME)], 9);
    assert.equal(row[column(LOAN)], 6);
  });

  it('writes an overpaid sale as an ordinary purchase, with no credit', () => {
    // R20 handed over for a R15 item: R5 goes back across the counter, so the
    // row records the R15 kept (ADR 002 D1 — overpayment is change, not credit).
    const sale = buildTransaction({ kind: 'sale', price_cents: 1500, paid_cents: 2000, occurred_at: at(3) });
    const [row] = dataRows(sheetFor([sale]));

    assert.equal(row[column(DESCRIPTION)], 'Purcase');
    assert.equal(row[column(INCOME)], 15);
    assert.equal(row[column(LOAN)], null);
  });

  it("writes an expense with the user's own text, in the Expense column only", () => {
    const expense = buildTransaction({
      kind: 'expense',
      paid_cents: 10000,
      description: 'Stock',
      occurred_at: at(3),
    });
    const [row] = dataRows(sheetFor([expense]));

    assert.equal(row[column(DESCRIPTION)], 'Stock');
    assert.equal(row[column(EXPENSE)], 100);
    assert.equal(row[column(INCOME)], null);
    assert.equal(row[column(LOAN)], null);
  });

  it('writes a repayment as income with a negative loan', () => {
    // The negative Loan is what keeps `Σ Loan` meaningful as net debt
    // outstanding rather than as total credit ever extended.
    const sale = buildTransaction({
      kind: 'sale',
      price_cents: 1500,
      paid_cents: 900,
      customer_id: naledi.id,
      occurred_at: at(3),
    });
    const repayment = buildTransaction({
      kind: 'repayment',
      paid_cents: 600,
      customer_id: naledi.id,
      occurred_at: at(4),
    });
    const rows = dataRows(sheetFor([sale, repayment]));

    assert.equal(rows[1][column(DESCRIPTION)], 'Naledi repaid');
    assert.equal(rows[1][column(INCOME)], 6);
    assert.equal(rows[1][column(LOAN)], -6);
  });

  it('leaves cells blank rather than zero, as the archive does', () => {
    const expense = buildTransaction({ kind: 'expense', paid_cents: 5000, occurred_at: at(3) });
    const [row] = dataRows(sheetFor([expense]));

    assert.equal(row[column(INCOME)], null);
    assert.equal(row[column(LOAN)], null);
  });

  it('dates rows in local time, matching the archive text format', () => {
    const expense = buildTransaction({ kind: 'expense', paid_cents: 5000, occurred_at: at(3, 9) });
    const [row] = dataRows(sheetFor([expense]));

    assert.equal(row[column(DATE)], '2026-07-03 09:00:00');
  });

  it('files a row under the local month, not the UTC one', () => {
    // The shop is at UTC+2, so 01:00 on the 1st is still the previous day in
    // UTC. Slicing the stored timestamp would file this under June.
    const early = buildTransaction({
      kind: 'expense',
      paid_cents: 5000,
      occurred_at: new Date(2026, 6, 1, 1, 0, 0).toISOString(),
    });
    assert.equal(exportSheets([early], [])[0].name, 'july 2026');
  });

  it('omits soft-deleted rows entirely (plan §4.2)', () => {
    const kept = buildTransaction({ kind: 'expense', paid_cents: 5000, occurred_at: at(3) });
    const gone = {
      ...buildTransaction({ kind: 'expense', paid_cents: 9900, occurred_at: at(4) }),
      deleted_at: at(5),
    };
    const rows = dataRows(sheetFor([kept, gone]));

    assert.equal(rows.length, 1);
    assert.equal(rows[0][column(EXPENSE)], 50);
  });

  it('orders rows within a sheet oldest first', () => {
    const first = buildTransaction({ kind: 'expense', paid_cents: 100, occurred_at: at(3) });
    const second = buildTransaction({ kind: 'expense', paid_cents: 200, occurred_at: at(9) });
    const rows = dataRows(sheetFor([second, first]));

    assert.deepEqual(rows.map((r) => r[column(EXPENSE)]), [1, 2]);
  });
});

describe('reversals in the sheet', () => {
  it('names the source as this file describes it, not as it is stored', () => {
    // The stored description is "Reversal — Sale", which would read oddly on a
    // sheet whose sale rows are called "Purcase".
    const sale = buildTransaction({ kind: 'sale', price_cents: 1500, paid_cents: 1500, occurred_at: at(3) });
    const reversal = buildReversal(sale);
    const rows = dataRows(sheetFor([sale, { ...reversal, occurred_at: at(4) }]));

    assert.equal(rows[1][column(DESCRIPTION)], 'Reversal — Purcase');
  });

  it('negates a reversed sale so the month nets to nothing', () => {
    const sale = buildTransaction({ kind: 'sale', price_cents: 1500, paid_cents: 1500, occurred_at: at(3) });
    const reversal = buildReversal(sale);
    const rows = dataRows(sheetFor([sale, { ...reversal, occurred_at: at(4) }]));

    assert.equal(rows[1][column(INCOME)], -15);
    assert.equal(sum(rows, column(INCOME)), 0);
  });

  it('cancels a reversed partial sale out of the Loan column', () => {
    // The regression this whole column exists to avoid. A reversal stores a
    // negated snapshot — price -1500, paid -900 — so `owedCents` on it gives
    // max(0, -1500 + 900) = 0, leaving the source's +R6 debt in the column
    // while the Credit tab correctly shows nothing owed.
    const sale = buildTransaction({
      kind: 'sale',
      price_cents: 1500,
      paid_cents: 900,
      customer_id: naledi.id,
      occurred_at: at(3),
    });
    const reversal = buildReversal(sale);

    assert.equal(loanCents(reversal), -600);

    const rows = dataRows(sheetFor([sale, { ...reversal, occurred_at: at(4) }]));
    assert.equal(rows[1][column(LOAN)], -6);
    assert.equal(sum(rows, column(LOAN)), 0);
  });

  it('restores the debt when a repayment is reversed', () => {
    const repayment = buildTransaction({
      kind: 'repayment',
      paid_cents: 600,
      customer_id: naledi.id,
      occurred_at: at(4),
    });
    const reversal = buildReversal(repayment);

    assert.equal(loanCents(repayment), -600);
    assert.equal(loanCents(reversal), 600);
  });

  it('negates a reversed expense', () => {
    const expense = buildTransaction({ kind: 'expense', paid_cents: 5000, occurred_at: at(3) });
    const reversal = buildReversal(expense);
    const rows = dataRows(sheetFor([expense, { ...reversal, occurred_at: at(4) }]));

    assert.equal(rows[1][column(EXPENSE)], -50);
    assert.equal(sum(rows, column(EXPENSE)), 0);
  });
});

describe('the Summary figures and the Loan column are the same arithmetic', () => {
  /** Every kind of row, including both reversal shapes. */
  const everyKind = () => {
    const sale = buildTransaction({
      kind: 'sale',
      price_cents: 1500,
      paid_cents: 900,
      customer_id: naledi.id,
      occurred_at: at(3),
    });
    const paid = buildTransaction({ kind: 'sale', price_cents: 2000, paid_cents: 2000, occurred_at: at(4) });
    const expense = buildTransaction({ kind: 'expense', paid_cents: 5000, occurred_at: at(5) });
    const repayment = buildTransaction({
      kind: 'repayment',
      paid_cents: 400,
      customer_id: naledi.id,
      occurred_at: at(6),
    });
    const reversedSale = buildTransaction({
      kind: 'sale',
      price_cents: 1000,
      paid_cents: 200,
      customer_id: naledi.id,
      occurred_at: at(7),
    });
    const saleReversal = { ...buildReversal(reversedSale), occurred_at: at(8) };
    const reversedRepayment = buildTransaction({
      kind: 'repayment',
      paid_cents: 300,
      customer_id: naledi.id,
      occurred_at: at(9),
    });
    const repaymentReversal = { ...buildReversal(reversedRepayment), occurred_at: at(10) };

    return [sale, paid, expense, repayment, reversedSale, saleReversal, reversedRepayment, repaymentReversal];
  };

  it('holds row by row: loan = credit given − repayments', () => {
    // Not a coincidence to be re-derived in two places — `loanCents` is defined
    // as this difference, so the number the Summary shows and the number the
    // spreadsheet column carries cannot drift apart.
    for (const tx of everyKind()) {
      assert.equal(loanCents(tx), creditGivenCents(tx) - repaymentCents(tx), `kind ${tx.kind}`);
    }
  });

  it('holds in aggregate, against the sheet actually written', () => {
    const rows = everyKind();
    const figures = summarise(rows);
    const sheetLoan = sum(dataRows(sheetFor(rows)), column(LOAN));

    assert.equal(
      Math.round(sheetLoan * 100),
      figures.creditGivenCents - figures.repaymentsCents,
    );
  });

  it('nets a reversed sale out of credit given', () => {
    const figures = summarise(everyKind());
    // R6 from the live partial sale; the reversed R8 debt cancels itself.
    assert.equal(figures.creditGivenCents, 600);
  });

  it('nets a reversed repayment out of repayments received', () => {
    const figures = summarise(everyKind());
    // R4 received and kept; the reversed R3 cancels itself.
    assert.equal(figures.repaymentsCents, 400);
  });
});

describe('an empty ledger', () => {
  it('still produces one sheet, because a workbook with none will not open', () => {
    const sheets = exportSheets([], [], '2026-07');
    assert.equal(sheets.length, 1);
    assert.equal(sheets[0].name, 'july 2026');
    assert.deepEqual(sheets[0].rows, [[...COLUMNS]]);
  });
});

describe('the export reconciles against the app (Phase 5 exit criterion)', () => {
  /**
   * A seeded ledger that has since been corrected.
   *
   * The seed itself contains no reversals and no deletions, so reconciling
   * against it alone would leave the Loan column's hardest case — a reversed
   * partial sale — untested by the very check meant to catch it. These are the
   * corrections ADR 005 D4 and ADR 007 permit, applied through the repository
   * so the rows are built exactly as the app would build them.
   */
  async function correctedLedger() {
    const repo = createMemoryRepository(seedData());
    const rows = await repo.listTransactions();

    const partialSale = rows.find((tx) => tx.kind === 'sale' && tx.customer_id);
    assert.ok(partialSale, 'the seed should contain a sale on credit');
    await repo.reverseTransaction(partialSale.id);

    const expense = rows.find((tx) => tx.kind === 'expense');
    assert.ok(expense, 'the seed should contain an expense');
    await repo.deleteTransaction(expense.id);

    return repo;
  }

  it('sums the Loan column to exactly what the Credit tab shows as owed', async () => {
    // The criterion the plan sets for this phase, as a test rather than a
    // manual comparison: if `loanCents` is ever "simplified" back to
    // `owedCents`, this is what fails.
    const repo = await correctedLedger();
    const [transactions, customers, owed] = await Promise.all([
      repo.listTransactions(),
      repo.listCustomers(),
      repo.totalOwedCents(),
    ]);

    const sheets = exportSheets(transactions, customers);
    const loanTotal = sheets.reduce((total, sheet) => total + sum(dataRows(sheet), column(LOAN)), 0);

    assert.ok(owed > 0, 'the seed should leave somebody owing, or this proves nothing');
    assert.equal(Math.round(loanTotal * 100), owed);
  });

  it('sums Income minus Expense to the same profit the month figures report', async () => {
    const repo = await correctedLedger();
    const [transactions, customers, months] = await Promise.all([
      repo.listTransactions(),
      repo.listCustomers(),
      repo.listMonths(),
    ]);

    const summaries = await Promise.all(months.map((month) => repo.monthSummary(month)));
    const expected = summaries.reduce((total, s) => total + s.profitCents, 0);

    const sheets = exportSheets(transactions, customers);
    const profit = sheets.reduce(
      (total, sheet) =>
        total + sum(dataRows(sheet), column(INCOME)) - sum(dataRows(sheet), column(EXPENSE)),
      0,
    );

    assert.equal(Math.round(profit * 100), expected);
  });

  it('writes every live transaction exactly once, and no deleted one', async () => {
    const repo = await correctedLedger();
    const [transactions, customers, withDeleted] = await Promise.all([
      repo.listTransactions(),
      repo.listCustomers(),
      repo.listTransactions({ includeDeleted: true }),
    ]);

    const written = exportSheets(transactions, customers).reduce(
      (count, sheet) => count + dataRows(sheet).length,
      0,
    );
    assert.equal(written, transactions.length);
    assert.ok(withDeleted.length > transactions.length, 'a row should have been deleted');
  });
});

/** Sum a column, treating blank cells as nothing. */
function sum(rows, index) {
  return rows.reduce((total, row) => total + (row[index] ?? 0), 0);
}

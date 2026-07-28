import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import * as XLSX from 'xlsx';

import { createMemoryRepository } from '../src/data/memoryRepository.js';
import { buildCustomer, buildTransaction } from '../src/data/rows.js';
import { seedData } from '../src/data/seed.js';
import { asAbortIfCancelled, buildWorkbook, exportFilename, toBase64 } from '../src/lib/xlsx.js';

/**
 * The generated file itself.
 *
 * `exportRows.test.js` covers what belongs in the spreadsheet; this covers that
 * a real `.xlsx` comes out the other side and says the same thing when read
 * back. SheetJS parses as well as writes, so the workbook is round-tripped
 * rather than inspected as bytes.
 *
 * `exportLedger` is not exercised here — sharing and downloading are browser
 * APIs, and they are checked by driving the live app.
 */

const naledi = buildCustomer('Naledi');
const at = (month, day, hour = 12) => new Date(2026, month - 1, day, hour, 0, 0).toISOString();

/** Build a workbook and read it straight back. */
async function roundTrip(transactions, customers = [naledi]) {
  const bytes = await buildWorkbook(transactions, customers);
  return XLSX.read(bytes, { type: 'array' });
}

const rowsOf = (book, name) =>
  XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, blankrows: false });

describe('the generated workbook', () => {
  it('opens, and carries the archive header row', async () => {
    const sale = buildTransaction({
      kind: 'sale',
      price_cents: 1500,
      paid_cents: 1500,
      occurred_at: at(7, 3),
    });
    const book = await roundTrip([sale]);

    assert.deepEqual(book.SheetNames, ['july 2026']);
    assert.deepEqual(rowsOf(book, 'july 2026')[0], [
      'Date',
      'Description',
      'Expense',
      'Income',
      'Loan',
    ]);
  });

  it('writes one worksheet per month, oldest first', async () => {
    const rows = [
      buildTransaction({ kind: 'expense', paid_cents: 500, occurred_at: at(9, 2) }),
      buildTransaction({ kind: 'expense', paid_cents: 500, occurred_at: at(7, 2) }),
      buildTransaction({ kind: 'expense', paid_cents: 500, occurred_at: at(8, 2) }),
    ];
    const book = await roundTrip(rows, []);

    assert.deepEqual(book.SheetNames, ['july 2026', 'august 2026', 'september 2026']);
  });

  it('writes amounts as Rand, not cents', async () => {
    // A human reads this file (plan §4.2). R15.50 must not arrive as 1550.
    const sale = buildTransaction({
      kind: 'sale',
      price_cents: 1550,
      paid_cents: 1550,
      occurred_at: at(7, 3),
    });
    const book = await roundTrip([sale]);

    assert.equal(book.Sheets['july 2026'].D2.v, 15.5);
  });

  it('leaves a cell with no amount genuinely empty, as the archive does', async () => {
    const expense = buildTransaction({
      kind: 'expense',
      paid_cents: 10000,
      description: 'Stock',
      occurred_at: at(7, 3),
    });
    const sheet = (await roundTrip([expense], [])).Sheets['july 2026'];

    assert.equal(sheet.C2.v, 100);
    // Income and Loan: absent, not zero.
    assert.equal(sheet.D2, undefined);
    assert.equal(sheet.E2, undefined);
  });

  it('keeps the date as local-time text rather than an Excel serial', async () => {
    // A date cell would be a serial, and SheetJS converts a JS Date into one
    // through a UTC/local step that shifts the value by the offset. In a ledger
    // that stores UTC and buckets in local time, that is a quiet corruption.
    const expense = buildTransaction({
      kind: 'expense',
      paid_cents: 5000,
      occurred_at: at(7, 3, 9),
    });
    const cell = (await roundTrip([expense], [])).Sheets['july 2026'].A2;

    assert.equal(cell.t, 's', 'the Date cell should be a string, not a number');
    assert.equal(cell.v, '2026-07-03 09:00:00');
  });

  it('describes a credit sale by customer and keeps the archive spelling elsewhere', async () => {
    const credit = buildTransaction({
      kind: 'sale',
      price_cents: 1500,
      paid_cents: 900,
      customer_id: naledi.id,
      occurred_at: at(7, 3),
    });
    const paid = buildTransaction({
      kind: 'sale',
      price_cents: 1500,
      paid_cents: 1500,
      occurred_at: at(7, 4),
    });
    const rows = rowsOf(await roundTrip([credit, paid]), 'july 2026');

    assert.equal(rows[1][0], '2026-07-03 12:00:00');
    assert.equal(rows[1][1], 'Naledi credit');
    // A hole in the array, not an explicit undefined — the cell is absent from
    // the file entirely, which is how the archive represents "no such amount".
    assert.ok(!(2 in rows[1]), 'the Expense cell should be absent');
    assert.equal(rows[1][3], 9);
    assert.equal(rows[1][4], 6);
    assert.equal(rows[2][1], 'Purcase');
  });

  it('survives a full seeded ledger and reconciles when read back', async () => {
    // The Phase 5 exit criterion, measured on the file rather than on the rows
    // that went into it: Σ Loan across every worksheet is what the Credit tab
    // reports as owed.
    const repo = createMemoryRepository(seedData());
    const rows = await repo.listTransactions();
    const partial = rows.find((tx) => tx.kind === 'sale' && tx.customer_id);
    await repo.reverseTransaction(partial.id);

    const [transactions, customers, owed] = await Promise.all([
      repo.listTransactions(),
      repo.listCustomers(),
      repo.totalOwedCents(),
    ]);

    const book = await roundTrip(transactions, customers);
    const loan = book.SheetNames.reduce(
      (total, name) =>
        total +
        rowsOf(book, name)
          .slice(1)
          .reduce((sheetTotal, row) => sheetTotal + (row[4] ?? 0), 0),
      0,
    );

    assert.ok(book.SheetNames.length > 0);
    assert.equal(Math.round(loan * 100), owed);
  });

  it('still opens when there is nothing to export', async () => {
    // The owner is told to take a backup before the first real sale, which is
    // exactly when the ledger is empty. A workbook with no sheets will not open.
    const book = await roundTrip([], []);

    assert.equal(book.SheetNames.length, 1);
    assert.deepEqual(rowsOf(book, book.SheetNames[0])[0], [
      'Date',
      'Description',
      'Expense',
      'Income',
      'Loan',
    ]);
  });
});

describe('the filename', () => {
  it('is dated so backups sort chronologically in a file list', () => {
    assert.equal(exportFilename(new Date(2026, 6, 26)), 'cash-management-2026-07-26.xlsx');
    assert.equal(exportFilename(new Date(2026, 0, 5)), 'cash-management-2026-01-05.xlsx');
  });
});

/**
 * The Android delivery route (ADR 010).
 *
 * `exportLedger` itself still needs a device — it reaches for Capacitor plugins
 * that only exist in the APK. These two helpers are the parts of it that fail
 * subtly rather than loudly, so they are checked here where a device is not
 * required.
 */
describe('handing the file to Android', () => {
  it('base64s a workbook-sized array without overflowing the stack', () => {
    // The bug this guards against needs size to appear: spreading a few hundred
    // thousand bytes as arguments throws RangeError, so a naive implementation
    // passes every small test and then fails on the first month worth backing
    // up. 400 kB is the order of the real SheetJS output.
    const big = new Uint8Array(400_000).map((_, i) => i % 256);

    const encoded = toBase64(big);

    assert.equal(typeof encoded, 'string');
    // Round-trip rather than trusting the length: a chunk boundary landing
    // mid-triplet would still produce a plausible-looking string.
    assert.deepEqual(new Uint8Array(Buffer.from(encoded, 'base64')), big);
  });

  it('encodes across chunk boundaries the same way one pass would', () => {
    // 0x8000 is the chunk size, so this straddles three of them at offsets that
    // are not multiples of 3 — where base64 padding would go wrong.
    const bytes = new Uint8Array(0x8000 * 2 + 7).map((_, i) => (i * 31) % 256);

    assert.equal(toBase64(bytes), Buffer.from(bytes).toString('base64'));
  });

  it('reshapes a dismissed share sheet into the AbortError the caller expects', () => {
    // Summary.jsx keys off the name to stay silent instead of reporting a
    // failure. Android says "Share canceled" with no name at all.
    const cancelled = asAbortIfCancelled(new Error('Share canceled'));

    assert.equal(cancelled.name, 'AbortError');
  });

  it('leaves a real failure alone so it still reaches the owner', () => {
    // The one thing worse than a failed backup is a failed backup reported as a
    // change of mind, which is what mapping this too broadly would cause.
    const real = new Error('No space left on device');

    assert.equal(asAbortIfCancelled(real), real);
    assert.notEqual(asAbortIfCancelled(real).name, 'AbortError');
  });
});

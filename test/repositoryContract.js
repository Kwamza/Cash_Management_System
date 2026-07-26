import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

/**
 * The repository contract, as a suite that can be run against any
 * implementation.
 *
 * ADR 005 D6 puts every storage access behind one interface so the engine can
 * be replaced without touching a screen. Running these same assertions against
 * both the in-memory store and IndexedDB is the evidence that the replacement
 * is behaviour-preserving — including the ADR 007 guards and the repayment cap,
 * which are the parts most likely to differ between a synchronous array scan
 * and a database transaction.
 *
 * Fixtures are built through the repository's own API rather than injected, so
 * the suite makes no assumption about how an implementation is constructed.
 *
 * @param {() => Promise<import('../src/data/repository.js').Repository>} makeRepo
 */
export function runContractTests(makeRepo) {
  const withCustomer = async () => {
    const repo = await makeRepo();
    const customer = await repo.findOrCreateCustomer('Sipho');
    return { customer, repo };
  };

  describe('changes_since_export (ADR 005 D3 — export is the only backup)', () => {
    it('counts every kind of local change, not just additions', async () => {
      const { repo } = await withCustomer();
      const expense = await repo.addTransaction({ kind: 'expense', paid_cents: 5000 });
      assert.equal((await repo.getSettings()).changes_since_export, 1);

      await repo.updateTransaction(expense.id, { paid_cents: 6000 });
      assert.equal((await repo.getSettings()).changes_since_export, 2);

      const reversal = await repo.reverseTransaction(expense.id);
      assert.equal((await repo.getSettings()).changes_since_export, 3);

      // Deleting the *reversal* is the legal deletion here — the reversed
      // expense itself is frozen (ADR 007 D1/D2).
      await repo.deleteTransaction(reversal.id);
      assert.equal((await repo.getSettings()).changes_since_export, 4);
    });

    it('resets the counter and stamps the time when a backup is taken', async () => {
      const repo = await makeRepo();
      await repo.addTransaction({ kind: 'expense', paid_cents: 5000 });
      assert.equal((await repo.getSettings()).last_exported_at, null);

      const { changes } = await repo.exportSnapshot();
      const after = await repo.markExported(changes);
      assert.equal(after.changes_since_export, 0);
      assert.ok(/Z$/.test(after.last_exported_at), 'the stamp is UTC ISO, like every other');

      // And what it returns is what a fresh read gives back — the value is
      // persisted, not just handed to the caller that asked for it.
      assert.deepEqual(await repo.getSettings(), after);
    });

    it('starts counting again from the next change after a backup', async () => {
      const repo = await makeRepo();
      await repo.addTransaction({ kind: 'expense', paid_cents: 5000 });
      const { changes } = await repo.exportSnapshot();
      await repo.markExported(changes);

      await repo.addTransaction({ kind: 'expense', paid_cents: 2000 });
      assert.equal((await repo.getSettings()).changes_since_export, 1);
    });

    it('leaves the presets alone — a backup is not a settings edit', async () => {
      const repo = await makeRepo();
      const presets = (await repo.getSettings()).preset_cents;
      const after = await repo.markExported(0);
      assert.deepEqual(after.preset_cents, presets);
    });

    it('keeps counting a change written after the snapshot the export used', async () => {
      // The export reads the ledger, builds a file, and only then stamps. A
      // write landing in that window — a second tab, or a save while the share
      // sheet is open — is not in the file, so it must survive the stamp.
      // Zeroing reported it as backed up and the nudge then said nothing.
      const repo = await makeRepo();
      await repo.addTransaction({ kind: 'expense', paid_cents: 5000 });

      const snapshot = await repo.exportSnapshot();
      await repo.addTransaction({ kind: 'sale', price_cents: 1500, paid_cents: 1500 });

      const after = await repo.markExported(snapshot.changes);
      assert.equal(after.changes_since_export, 1, 'the row that missed the file still counts');
    });

    it('never drives the counter below zero', async () => {
      const repo = await makeRepo();
      const after = await repo.markExported(99);
      assert.equal(after.changes_since_export, 0);
    });
  });

  describe('preset amounts (ADR 004 D3)', () => {
    it('ships the four values the ADR chose', async () => {
      const repo = await makeRepo();
      assert.deepEqual((await repo.getSettings()).preset_cents, [1500, 3000, 4500, 6000]);
    });

    it('round-trips an edit, in the order it was given', async () => {
      const repo = await makeRepo();
      const saved = await repo.saveSettings({ preset_cents: [2000, 1000, 5000, 3000] });
      assert.deepEqual(saved.preset_cents, [2000, 1000, 5000, 3000]);
      assert.deepEqual((await repo.getSettings()).preset_cents, [2000, 1000, 5000, 3000]);
    });

    it('refuses to store an invalid set', async () => {
      // The guard is at the repository boundary rather than in the settings
      // sheet, so it holds whichever caller is writing.
      const repo = await makeRepo();
      await assert.rejects(() => repo.saveSettings({ preset_cents: [1500, 3000, 4500] }));
      await assert.rejects(() => repo.saveSettings({ preset_cents: [1500, 0, 4500, 6000] }));
      assert.deepEqual((await repo.getSettings()).preset_cents, [1500, 3000, 4500, 6000]);
    });

    it('does not count as a change needing a backup', async () => {
      // `changes_since_export` measures ledger work (ADR 005 D3). Editing a
      // button is configuration, and would not alter a generated spreadsheet.
      const repo = await makeRepo();
      await repo.saveSettings({ preset_cents: [2000, 1000, 5000, 3000] });
      assert.equal((await repo.getSettings()).changes_since_export, 0);
    });
  });

  describe('exportSnapshot', () => {
    it('reads the rows, the customers and the counter together', async () => {
      const { customer, repo } = await withCustomer();
      await repo.addTransaction({
        kind: 'sale',
        price_cents: 1500,
        paid_cents: 900,
        customer_id: customer.id,
      });

      const snapshot = await repo.exportSnapshot();
      assert.equal(snapshot.transactions.length, 1);
      assert.equal(snapshot.customers.length, 1);
      assert.equal(snapshot.changes, 1);
    });

    it('leaves soft-deleted rows out, like every other read', async () => {
      const repo = await makeRepo();
      const kept = await repo.addTransaction({ kind: 'expense', paid_cents: 5000 });
      const gone = await repo.addTransaction({ kind: 'expense', paid_cents: 9900 });
      await repo.deleteTransaction(gone.id);

      const snapshot = await repo.exportSnapshot();
      assert.deepEqual(
        snapshot.transactions.map((tx) => tx.id),
        [kept.id],
      );
    });

    it('agrees with the ordinary reads it stands in for', async () => {
      const { customer, repo } = await withCustomer();
      await repo.addTransaction({ kind: 'expense', paid_cents: 5000 });
      await repo.addTransaction({
        kind: 'sale',
        price_cents: 1500,
        paid_cents: 900,
        customer_id: customer.id,
      });

      const snapshot = await repo.exportSnapshot();
      assert.deepEqual(snapshot.transactions, await repo.listTransactions());
      assert.deepEqual(snapshot.customers, await repo.listCustomers());
    });
  });

  describe('ADR 007 — reversal pairs are frozen', () => {
    /** The R15-sold-for-R9 case from ADR 002 D1, then reversed. */
    const reversedSale = async () => {
      const { customer, repo } = await withCustomer();
      const sale = await repo.addTransaction({
        kind: 'sale',
        price_cents: 1500,
        paid_cents: 900,
        customer_id: customer.id,
      });
      const reversal = await repo.reverseTransaction(sale.id);
      return { repo, sale, reversal, month: (await repo.listMonths())[0] };
    };

    it('nets to nothing once reversed', async () => {
      const { repo, month } = await reversedSale();
      assert.equal((await repo.monthSummary(month)).incomeCents, 0);
      assert.equal(await repo.totalOwedCents(), 0);
    });

    it('refuses to edit a reversed row', async () => {
      const { repo, sale, month } = await reversedSale();
      await assert.rejects(
        () => repo.updateTransaction(sale.id, { paid_cents: 1000 }),
        /has been reversed/,
      );
      // The defect this closes: income drifted to R1.
      assert.equal((await repo.monthSummary(month)).incomeCents, 0);
    });

    it('refuses to delete a reversed row', async () => {
      const { repo, sale, month } = await reversedSale();
      await assert.rejects(() => repo.deleteTransaction(sale.id), /has been reversed/);
      // The defect this closes: an orphaned reversal drove income to -R9.
      assert.equal((await repo.monthSummary(month)).incomeCents, 0);
    });

    it('refuses to edit the reversal itself', async () => {
      const { repo, reversal } = await reversedSale();
      await assert.rejects(
        () => repo.updateTransaction(reversal.id, { paid_cents: -100 }),
        /reversal cannot be edited/,
      );
    });

    it('refuses to reverse the same row twice', async () => {
      const { repo, sale } = await reversedSale();
      await assert.rejects(() => repo.reverseTransaction(sale.id), /already been reversed/);
    });

    it('deleting the reversal undoes it and unfreezes the source (D2)', async () => {
      const { repo, sale, reversal, month } = await reversedSale();
      await repo.deleteTransaction(reversal.id);

      assert.equal((await repo.monthSummary(month)).incomeCents, 900);
      assert.equal(await repo.totalOwedCents(), 600);

      // Unfrozen: the original is editable again.
      const edited = await repo.updateTransaction(sale.id, { paid_cents: 1000 });
      assert.equal(edited.paid_cents, 1000);
      assert.equal(await repo.totalOwedCents(), 500);
    });

    it('leaves ordinary rows freely editable and deletable (ADR 005 D4)', async () => {
      const { repo } = await withCustomer();
      const expense = await repo.addTransaction({ kind: 'expense', paid_cents: 5000 });
      const edited = await repo.updateTransaction(expense.id, { paid_cents: 6000 });
      assert.equal(edited.paid_cents, 6000);
      await repo.deleteTransaction(expense.id);
      assert.equal((await repo.listTransactions()).length, 0);
    });

    it('will not let an edit rewrite the reversal linkage', async () => {
      const { repo } = await withCustomer();
      const sale = await repo.addTransaction({ kind: 'sale', price_cents: 1500, paid_cents: 1500 });
      const edited = await repo.updateTransaction(sale.id, {
        kind: 'reversal',
        reverses_id: 'somewhere-else',
      });
      assert.equal(edited.kind, 'sale');
      assert.equal(edited.reverses_id, null);
    });
  });

  describe('soft-deleted rows are gone to the write paths too', () => {
    const deletedExpense = async () => {
      const { repo } = await withCustomer();
      const expense = await repo.addTransaction({ kind: 'expense', paid_cents: 5000 });
      const month = (await repo.listMonths())[0];
      await repo.deleteTransaction(expense.id);
      return { repo, expense, month };
    };

    it('refuses to reverse a deleted row', async () => {
      const { repo, expense, month } = await deletedExpense();
      await assert.rejects(() => repo.reverseTransaction(expense.id), /already been deleted/);
      // The defect this closes: the reversal survived while its source did not,
      // so its negated amount landed alone and drove expenses to -R50.
      assert.equal((await repo.monthSummary(month)).expenseCents, 0);
    });

    it('refuses to edit a deleted row', async () => {
      const { repo, expense } = await deletedExpense();
      await assert.rejects(
        () => repo.updateTransaction(expense.id, { paid_cents: 9999 }),
        /already been deleted/,
      );
    });

    it('refuses to delete a deleted row', async () => {
      const { repo, expense } = await deletedExpense();
      await assert.rejects(() => repo.deleteTransaction(expense.id), /already been deleted/);
    });

    it('agrees with the read side about what exists', async () => {
      const { repo, expense } = await deletedExpense();
      assert.equal(await repo.getTransaction(expense.id), null);
      await assert.rejects(() => repo.updateTransaction(expense.id, {}), /already been deleted/);
    });
  });

  describe('fields an edit may not rewrite', () => {
    it('keeps recorded_by, so later staff attribution needs no backfill (ADR 001 D6)', async () => {
      const { repo } = await withCustomer();
      const sale = await repo.addTransaction({ kind: 'sale', price_cents: 1500, paid_cents: 1500 });
      const edited = await repo.updateTransaction(sale.id, { recorded_by: 'somebody-else' });
      assert.equal(edited.recorded_by, sale.recorded_by);
    });

    it('still allows the amounts, description and date to change (ADR 005 D4)', async () => {
      const { repo } = await withCustomer();
      const expense = await repo.addTransaction({ kind: 'expense', paid_cents: 5000 });
      const edited = await repo.updateTransaction(expense.id, {
        paid_cents: 6000,
        description: 'Stock — corrected',
        occurred_at: '2026-07-01T09:00:00.000Z',
      });
      assert.equal(edited.paid_cents, 6000);
      assert.equal(edited.description, 'Stock — corrected');
      assert.equal(edited.occurred_at, '2026-07-01T09:00:00.000Z');
    });
  });

  describe('settings carry timestamps like every other table (ADR 005 D6)', () => {
    it('is stamped on creation', async () => {
      const { repo } = await withCustomer();
      const settings = await repo.getSettings();
      assert.ok(/Z$/.test(settings.created_at));
      assert.ok(/Z$/.test(settings.updated_at));
    });

    it('keeps created_at and moves updated_at on save', async () => {
      const { repo } = await withCustomer();
      const before = await repo.getSettings();
      const after = await repo.saveSettings({ preset_cents: [1000, 2000, 3000, 4000] });
      assert.equal(after.created_at, before.created_at);
      assert.ok(after.updated_at >= before.updated_at);
      assert.deepEqual(after.preset_cents, [1000, 2000, 3000, 4000]);
    });

    it('defaults the presets to ADR 004 D3 values', async () => {
      const { repo } = await withCustomer();
      assert.deepEqual((await repo.getSettings()).preset_cents, [1500, 3000, 4500, 6000]);
    });
  });

  describe('a repayment cannot settle more than is owed (ADR 002 D1)', () => {
    const owingSix = async () => {
      const { customer, repo } = await withCustomer();
      await repo.addTransaction({
        kind: 'sale',
        price_cents: 1500,
        paid_cents: 900,
        customer_id: customer.id,
      });
      return { customer, repo, month: (await repo.listMonths())[0] };
    };

    it('records only the part that clears the debt', async () => {
      const { customer, repo, month } = await owingSix();
      // R20 handed over against a R6 balance: R14 goes back as change.
      const repayment = await repo.addTransaction({
        kind: 'repayment',
        paid_cents: 2000,
        customer_id: customer.id,
      });
      assert.equal(repayment.paid_cents, 600);
      assert.equal(await repo.totalOwedCents(), 0);
      // Income is the R15 item, not R9 + R20.
      assert.equal((await repo.monthSummary(month)).incomeCents, 1500);
    });

    it('keeps the export Loan column equal to the debt outstanding', async () => {
      const { customer, repo, month } = await owingSix();
      await repo.addTransaction({ kind: 'repayment', paid_cents: 2000, customer_id: customer.id });

      // Plan §4.1: a sale writes Loan = owed, a repayment writes Loan = −amount.
      const rows = await repo.listTransactions({ month });
      const loanColumn = rows.reduce((sum, tx) => {
        if (tx.kind === 'sale') return sum + (tx.price_cents - tx.paid_cents);
        if (tx.kind === 'repayment') return sum - tx.paid_cents;
        return sum;
      }, 0);
      assert.equal(loanColumn, await repo.totalOwedCents());
      assert.equal(loanColumn, 0, 'must not go negative — that would read as the shop owing them');
    });

    it('leaves a normal partial repayment alone', async () => {
      const { customer, repo } = await owingSix();
      const repayment = await repo.addTransaction({
        kind: 'repayment',
        paid_cents: 200,
        customer_id: customer.id,
      });
      assert.equal(repayment.paid_cents, 200);
      assert.equal(await repo.totalOwedCents(), 400);
    });

    it('refuses a repayment from someone who owes nothing', async () => {
      const { customer, repo } = await withCustomer();
      await assert.rejects(
        () => repo.addTransaction({ kind: 'repayment', paid_cents: 500, customer_id: customer.id }),
        /does not owe you anything/,
      );
    });
  });

  describe('repository write paths', () => {
    it('normalises customer names on lookup (ADR 001 D3)', async () => {
      const { customer, repo } = await withCustomer();
      assert.equal((await repo.findOrCreateCustomer('  sIpHo ')).id, customer.id);
      assert.equal((await repo.listCustomers()).length, 1);
    });

    it('creates a customer that does not exist yet', async () => {
      const { repo } = await withCustomer();
      const created = await repo.findOrCreateCustomer('Naledi');
      assert.equal(created.name, 'Naledi');
      assert.equal((await repo.listCustomers()).length, 2);
    });

    it('moves the balance when a sale leaves a shortfall', async () => {
      const { customer, repo } = await withCustomer();
      await repo.addTransaction({
        kind: 'sale',
        price_cents: 1500,
        paid_cents: 900,
        customer_id: customer.id,
      });
      assert.equal(await repo.totalOwedCents(), 600);
    });

    it('hides soft-deleted rows but keeps them on request', async () => {
      const { repo } = await withCustomer();
      const sale = await repo.addTransaction({ kind: 'sale', price_cents: 1500, paid_cents: 1500 });
      await repo.deleteTransaction(sale.id);

      assert.equal((await repo.listTransactions()).length, 0);
      assert.equal((await repo.listTransactions({ includeDeleted: true })).length, 1);
      assert.equal(await repo.getTransaction(sale.id), null);
    });

    it('rejects an unnamed debt on the edit path too (ADR 002 D5)', async () => {
      const { customer, repo } = await withCustomer();
      const sale = await repo.addTransaction({
        kind: 'sale',
        price_cents: 1500,
        paid_cents: 900,
        customer_id: customer.id,
      });
      await assert.rejects(
        () => repo.updateTransaction(sale.id, { customer_id: null }),
        /needs a customer/,
      );
    });

    it('reports months newest first, in local time', async () => {
      const { repo } = await withCustomer();
      await repo.addTransaction({
        kind: 'sale',
        price_cents: 1500,
        paid_cents: 1500,
        occurred_at: new Date(2026, 5, 15, 10).toISOString(),
      });
      await repo.addTransaction({
        kind: 'sale',
        price_cents: 1500,
        paid_cents: 1500,
        occurred_at: new Date(2026, 6, 1, 1, 30).toISOString(), // 23:30 UTC on 30 June
      });
      assert.deepEqual(await repo.listMonths(), ['2026-07', '2026-06']);
    });

    it('returns transactions newest first', async () => {
      const { repo } = await withCustomer();
      await repo.addTransaction({
        kind: 'expense',
        paid_cents: 100,
        description: 'older',
        occurred_at: new Date(2026, 6, 1, 9).toISOString(),
      });
      await repo.addTransaction({
        kind: 'expense',
        paid_cents: 200,
        description: 'newer',
        occurred_at: new Date(2026, 6, 2, 9).toISOString(),
      });
      const rows = await repo.listTransactions();
      assert.deepEqual(
        rows.map((tx) => tx.description),
        ['newer', 'older'],
      );
    });
  });
}

/**
 * IndexedDB implementation of the Repository interface (ADR 003 D3).
 *
 * This is the system of record from Phase 4 onward. It implements exactly the
 * contract in repository.js, and it reuses rows.js and derive.js untouched —
 * those were deliberately kept outside the repository implementations so that
 * what a balance means, and what a valid row is, cannot drift between engines.
 *
 * Two things are worth knowing about the shape of the queries:
 *
 * **Every mutation runs inside a Dexie `rw` transaction.** This is not ceremony.
 * `addTransaction` reads the derived balance to cap a repayment (ADR 002 D1)
 * and then writes; the edit, delete and reverse paths each read the reversal
 * set for the ADR 007 guards and then write. Without a transaction two quick
 * taps could both act on the same pre-write state.
 *
 * **Derivations read whole tables rather than querying an index.** Balances,
 * month lists and the guards all need every row, and the recorded volume is a
 * few hundred rows a year. Range-querying the `occurred_at` index was
 * considered and rejected: timestamps are stored in UTC while months and days
 * are bucketed in local time, and conflating the two is exactly the defect the
 * Phase 1 review found in `activeDays`.
 */

import { SETTINGS_ID, createDb } from './db.js';
import {
  customerBalances as deriveBalances,
  totalOwedCents as deriveTotalOwed,
  monthKey,
  reversedIds,
  summarise,
} from './derive.js';
import {
  assertDeletable,
  assertEditable,
  assertReversible,
  buildCustomer,
  buildReversal,
  buildSettings,
  buildTransaction,
  nameKey,
  normaliseRepayment,
  nowIso,
  remainingChanges,
  validateEdited,
  validateSettingsPatch,
} from './rows.js';

/**
 * @param {import('dexie').Dexie} [db]
 * @returns {import('./repository.js').Repository}
 */
export function createDexieRepository(db = createDb()) {
  /**
   * The single settings row has to exist before anything can increment
   * `changes_since_export`, and it must be persisted rather than defaulted on
   * each read — otherwise its timestamps would move every time it was looked at.
   */
  const ready = db.transaction('rw', db.settings, async () => {
    if (!(await db.settings.get(SETTINGS_ID))) {
      await db.settings.put({ ...buildSettings(), id: SETTINGS_ID });
    }
  });

  const allTransactions = () => db.transactions.toArray();
  const liveTransactions = async () => (await allTransactions()).filter((tx) => !tx.deleted_at);
  const liveCustomers = async () => (await db.customers.toArray()).filter((c) => !c.deleted_at);

  /**
   * Fetch a row that the write paths are allowed to touch.
   *
   * Soft-deleted rows are invisible to every read, so the write paths treat
   * them as gone too. Without this a deleted row could still be reversed, and
   * the reversal would have nothing to cancel — its negated amount would land
   * on the figures alone and drive them below zero.
   */
  const findLive = async (id) => {
    const row = await db.transactions.get(id);
    if (!row) throw new Error(`No transaction with id ${id}`);
    if (row.deleted_at) throw new Error('This entry has already been deleted.');
    return row;
  };

  /**
   * The settings row, recreated if it has gone missing.
   *
   * It is written once at startup and no app code deletes it — but the database
   * is shared across tabs, so a second tab loading `?empty` clears it underneath
   * a running instance. Without this, every write afterwards failed with a raw
   * TypeError. The in-memory implementation cannot reach that state (its
   * settings live in a closure), so the shared contract tests cannot catch it;
   * see test/dexieRepository.test.js.
   */
  const settingsRow = async () => {
    const existing = await db.settings.get(SETTINGS_ID);
    if (existing) return existing;
    const fresh = { ...buildSettings(), id: SETTINGS_ID };
    await db.settings.put(fresh);
    return fresh;
  };

  /** Every mutation moves the ledger away from the last export (ADR 005 D3). */
  const countChange = async () => {
    const current = await settingsRow();
    await db.settings.put({
      ...current,
      changes_since_export: current.changes_since_export + 1,
      updated_at: nowIso(),
    });
  };

  /** The stored settings row without its database key, matching the contract. */
  const readSettings = async () => {
    const { id, ...rest } = await settingsRow();
    return rest;
  };

  const api = {
    async listTransactions(filter = {}) {
      let rows = await allTransactions();
      if (!filter.includeDeleted) rows = rows.filter((tx) => !tx.deleted_at);
      if (filter.month) rows = rows.filter((tx) => monthKey(tx.occurred_at) === filter.month);
      if (filter.customerId) rows = rows.filter((tx) => tx.customer_id === filter.customerId);
      return rows.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
    },

    async getTransaction(id) {
      const row = await db.transactions.get(id);
      return row && !row.deleted_at ? row : null;
    },

    async addTransaction(input) {
      return db.transaction('rw', db.transactions, db.customers, db.settings, async () => {
        // A repayment cannot settle more than is owed. The cap needs the
        // derived balance, so it is applied here rather than in
        // buildTransaction, which only ever sees one row.
        let prepared = input;
        if (input.kind === 'repayment') {
          const [transactions, customers] = await Promise.all([
            liveTransactions(),
            liveCustomers(),
          ]);
          const owed =
            deriveBalances(transactions, customers).find(
              (balance) => balance.customerId === input.customer_id,
            )?.balanceCents ?? 0;
          prepared = { ...input, paid_cents: normaliseRepayment(input.paid_cents, owed) };
        }

        const row = buildTransaction(prepared);
        await db.transactions.add(row);
        await countChange();
        return row;
      });
    },

    async updateTransaction(id, patch) {
      return db.transaction('rw', db.transactions, db.settings, async () => {
        const existing = await findLive(id);
        assertEditable(existing, reversedIds(await allTransactions()));

        const updated = validateEdited({
          ...existing,
          ...patch,
          // Identity, authorship and reversal linkage are not editable:
          // rewriting them would break the pairing ADR 007 depends on, and
          // `recorded_by` exists so rows can be attributed to staff accounts
          // later without a backfill (ADR 001 D6).
          id: existing.id,
          kind: existing.kind,
          reverses_id: existing.reverses_id,
          reverses_kind: existing.reverses_kind,
          recorded_by: existing.recorded_by,
          created_at: existing.created_at,
          updated_at: nowIso(),
        });

        await db.transactions.put(updated);
        await countChange();
        return updated;
      });
    },

    async deleteTransaction(id) {
      await db.transaction('rw', db.transactions, db.settings, async () => {
        const existing = await findLive(id);
        assertDeletable(existing, reversedIds(await allTransactions()));
        const stamp = nowIso();
        await db.transactions.put({ ...existing, deleted_at: stamp, updated_at: stamp });
        await countChange();
      });
    },

    async reverseTransaction(id) {
      return db.transaction('rw', db.transactions, db.settings, async () => {
        const existing = await findLive(id);
        assertReversible(existing, reversedIds(await allTransactions()));
        const reversal = buildReversal(existing);
        await db.transactions.add(reversal);
        await countChange();
        return reversal;
      });
    },

    async listMonths() {
      const rows = await liveTransactions();
      return [...new Set(rows.map((tx) => monthKey(tx.occurred_at)))].sort().reverse();
    },

    async listCustomers() {
      return (await liveCustomers()).sort((a, b) => a.name.localeCompare(b.name));
    },

    /**
     * ADR 001 D3 — matching on the normalised key is what stops a typo silently
     * creating a phantom debtor. The `&name_key` unique index in db.js is the
     * backstop if anything ever tries to insert a duplicate around this.
     */
    async findOrCreateCustomer(name) {
      return db.transaction('rw', db.customers, async () => {
        const key = nameKey(name);
        const existing = await db.customers.where('name_key').equals(key).first();
        if (existing && !existing.deleted_at) return existing;
        const row = buildCustomer(name);
        await db.customers.add(row);
        return row;
      });
    },

    async customerBalances() {
      const [transactions, customers] = await Promise.all([liveTransactions(), liveCustomers()]);
      return deriveBalances(transactions, customers);
    },

    async totalOwedCents() {
      const [transactions, customers] = await Promise.all([liveTransactions(), liveCustomers()]);
      return deriveTotalOwed(transactions, customers);
    },

    async monthSummary(month) {
      const rows = await liveTransactions();
      return summarise(rows.filter((tx) => monthKey(tx.occurred_at) === month));
    },

    async getSettings() {
      return readSettings();
    },

    async saveSettings(patch) {
      return db.transaction('rw', db.settings, async () => {
        const current = await settingsRow();
        await db.settings.put({
          ...current,
          ...validateSettingsPatch(patch),
          id: SETTINGS_ID,
          created_at: current.created_at,
          updated_at: nowIso(),
        });
        return readSettings();
      });
    },

    /**
     * Everything the export writes, plus the change count it represents, read
     * in a single transaction.
     *
     * The rows, the customers and the counter have to agree with each other or
     * the stamp that follows is meaningless. Read separately, a write landing
     * between them would produce a file missing a row and a counter claiming
     * otherwise.
     *
     * `rw` rather than `r` because `settingsRow` recreates the row if a second
     * tab has cleared it.
     */
    async exportSnapshot() {
      return db.transaction('rw', db.transactions, db.customers, db.settings, async () => {
        const [transactions, customers, settings] = await Promise.all([
          liveTransactions(),
          liveCustomers(),
          settingsRow(),
        ]);
        return {
          transactions: transactions.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)),
          customers: customers.sort((a, b) => a.name.localeCompare(b.name)),
          changes: settings.changes_since_export,
        };
      });
    },

    /**
     * A backup was taken (ADR 005 D3), covering `changesExported` of the
     * changes recorded so far. Anything written since that snapshot stays on
     * the counter — see `remainingChanges` for why this is not simply zero.
     *
     * Read-then-write like every other mutation here, so it goes in a
     * transaction: the stamp must not land on a settings row that a concurrent
     * write has already moved on from.
     */
    async markExported(changesExported) {
      return db.transaction('rw', db.settings, async () => {
        const current = await settingsRow();
        const stamp = nowIso();
        await db.settings.put({
          ...current,
          last_exported_at: stamp,
          changes_since_export: remainingChanges(current.changes_since_export, changesExported),
          id: SETTINGS_ID,
          updated_at: stamp,
        });
        return readSettings();
      });
    },
  };

  // Nothing runs until the settings row exists, so no caller has to know that
  // opening the database is asynchronous.
  return Object.fromEntries(
    Object.entries(api).map(([name, method]) => [
      name,
      async (...args) => {
        await ready;
        return method(...args);
      },
    ]),
  );
}

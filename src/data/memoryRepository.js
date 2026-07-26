/**
 * In-memory implementation of the Repository interface.
 *
 * Phases 1–3 run against this so screens can be built and looked at on a phone
 * before persistence exists. Phase 4 replaces it with Dexie; the contract, the
 * validation in rows.js, and the derivations in derive.js all stay put.
 *
 * State is held in plain arrays and does not survive a refresh. That is the
 * point — it keeps anyone from mistaking this for a place to record real sales
 * before the export gate in Phase 5.
 */

import {
  customerBalances as deriveBalances,
  monthKey,
  reversedIds,
  summarise,
  totalOwedCents as deriveTotalOwed,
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
 * @param {{transactions?: object[], customers?: object[], settings?: object}} [initial]
 * @returns {import('./repository.js').Repository}
 */
export function createMemoryRepository(initial = {}) {
  let transactions = [...(initial.transactions ?? [])];
  let customers = [...(initial.customers ?? [])];
  let settings = buildSettings(initial.settings);

  /** Soft-deleted rows are invisible to everything except an explicit opt-in. */
  const visible = (includeDeleted) =>
    includeDeleted ? transactions : transactions.filter((tx) => !tx.deleted_at);

  /**
   * Index of a *live* row.
   *
   * Soft-deleted rows are invisible to every read — `getTransaction` returns
   * null for them — so the write paths treat them as gone too. Without this a
   * deleted row could still be edited or reversed, and reversing one leaves a
   * reversal with nothing to cancel: the source is filtered out of the
   * derivations while the reversal is not, so its negated amount lands on the
   * figures alone and drives them below zero (the failure ADR 007 exists to
   * prevent, reached by deleting first rather than reversing first).
   */
  const findLiveIndex = (id) => {
    const index = transactions.findIndex((tx) => tx.id === id);
    if (index === -1) throw new Error(`No transaction with id ${id}`);
    if (transactions[index].deleted_at) throw new Error('This entry has already been deleted.');
    return index;
  };

  /** Every mutation moves the ledger away from the last export (ADR 005 D3). */
  const countChange = () => {
    settings = {
      ...settings,
      changes_since_export: settings.changes_since_export + 1,
      updated_at: nowIso(),
    };
  };

  /**
   * Ids cancelled by a *live* reversal. Recomputed per call, so deleting a
   * reversal unfreezes its source immediately (ADR 007 D2).
   */
  const reversed = () => reversedIds(transactions);

  return {
    async listTransactions(filter = {}) {
      let rows = visible(filter.includeDeleted);
      if (filter.month) rows = rows.filter((tx) => monthKey(tx.occurred_at) === filter.month);
      if (filter.customerId) rows = rows.filter((tx) => tx.customer_id === filter.customerId);
      return rows
        .slice()
        .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))
        .map(clone);
    },

    async getTransaction(id) {
      const found = transactions.find((tx) => tx.id === id && !tx.deleted_at);
      return found ? clone(found) : null;
    },

    async addTransaction(input) {
      // A repayment cannot settle more than is owed. The cap needs the derived
      // balance, so it is applied here rather than in buildTransaction, which
      // only ever sees one row (ADR 002 D1's rule, applied to repayments).
      const prepared =
        input.kind === 'repayment'
          ? {
              ...input,
              paid_cents: normaliseRepayment(
                input.paid_cents,
                deriveBalances(visible(false), customers).find(
                  (balance) => balance.customerId === input.customer_id,
                )?.balanceCents ?? 0,
              ),
            }
          : input;

      const row = buildTransaction(prepared);
      transactions.push(row);
      countChange();
      return clone(row);
    },

    async updateTransaction(id, patch) {
      const index = findLiveIndex(id);
      const existing = transactions[index];
      assertEditable(existing, reversed());

      const updated = validateEdited({
        ...existing,
        ...patch,
        // Identity, authorship and reversal linkage are not editable: rewriting
        // them would break the pairing ADR 007 depends on, and `recorded_by`
        // exists so rows can be attributed to staff accounts later without a
        // backfill (ADR 001 D6) — a value an edit can overwrite would not
        // survive that. Change the amounts, the description, the customer or
        // the date — not what the row *is* or who entered it.
        id: existing.id,
        kind: existing.kind,
        reverses_id: existing.reverses_id,
        reverses_kind: existing.reverses_kind,
        recorded_by: existing.recorded_by,
        created_at: existing.created_at,
        updated_at: nowIso(),
      });
      transactions[index] = updated;
      countChange();
      return clone(updated);
    },

    async deleteTransaction(id) {
      const index = findLiveIndex(id);
      assertDeletable(transactions[index], reversed());
      const stamp = nowIso();
      transactions[index] = {
        ...transactions[index],
        deleted_at: stamp,
        updated_at: stamp,
      };
      countChange();
    },

    async reverseTransaction(id) {
      const index = findLiveIndex(id);
      assertReversible(transactions[index], reversed());
      const reversal = buildReversal(transactions[index]);
      transactions.push(reversal);
      countChange();
      return clone(reversal);
    },

    async listMonths() {
      const keys = new Set(visible(false).map((tx) => monthKey(tx.occurred_at)));
      return [...keys].sort().reverse();
    },

    async listCustomers() {
      return customers
        .filter((c) => !c.deleted_at)
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(clone);
    },

    /**
     * ADR 001 D3 — matching on the normalised key is what stops a typo
     * silently creating a phantom debtor.
     */
    async findOrCreateCustomer(name) {
      const key = nameKey(name);
      const existing = customers.find((c) => c.name_key === key && !c.deleted_at);
      if (existing) return clone(existing);
      const row = buildCustomer(name);
      customers.push(row);
      return clone(row);
    },

    async customerBalances() {
      return deriveBalances(visible(false), customers);
    },

    async totalOwedCents() {
      return deriveTotalOwed(visible(false), customers);
    },

    async monthSummary(month) {
      const rows = visible(false).filter((tx) => monthKey(tx.occurred_at) === month);
      return summarise(rows);
    },

    async getSettings() {
      return { ...settings };
    },

    async saveSettings(patch) {
      settings = {
        ...settings,
        ...validateSettingsPatch(patch),
        created_at: settings.created_at,
        updated_at: nowIso(),
      };
      return { ...settings };
    },

    /**
     * Everything the export writes, read together with the change count it
     * represents. See the contract in repository.js for why this is one call.
     */
    async exportSnapshot() {
      return {
        transactions: visible(false)
          .slice()
          .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))
          .map(clone),
        customers: customers
          .filter((c) => !c.deleted_at)
          .slice()
          .sort((a, b) => a.name.localeCompare(b.name))
          .map(clone),
        changes: settings.changes_since_export,
      };
    },

    /**
     * A backup was taken (ADR 005 D3), covering `changesExported` of the
     * changes recorded so far. Anything written since that snapshot stays on
     * the counter, because it is not in the file.
     */
    async markExported(changesExported) {
      const stamp = nowIso();
      settings = {
        ...settings,
        last_exported_at: stamp,
        changes_since_export: remainingChanges(settings.changes_since_export, changesExported),
        updated_at: stamp,
      };
      return { ...settings };
    },
  };
}

/** Hand out copies, so a component holding a row cannot mutate the store. */
const clone = (row) => ({ ...row });

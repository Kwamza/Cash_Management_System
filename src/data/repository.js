/**
 * The data boundary (ADR 005 D6).
 *
 * This is the only surface the UI is allowed to read or write through. In
 * Phase 4 the in-memory implementation is replaced by a Dexie one and *no
 * screen should change*. If a screen needs editing during that swap, this
 * boundary was drawn wrong — fix the boundary, not the screen.
 *
 * Every method is async even though the in-memory implementation could answer
 * synchronously. IndexedDB cannot, so awaiting from the start is what makes
 * the Phase 4 swap invisible.
 *
 * It is also where a sync layer would attach if Supabase is ever added
 * (ADR 005 D6, step 4).
 *
 * @typedef {object} Repository
 * @property {(filter?: {month?: string, customerId?: string, includeDeleted?: boolean}) => Promise<import('./derive.js').Transaction[]>} listTransactions
 *           newest first; `month` is a local-time "YYYY-MM" key
 * @property {(id: string) => Promise<import('./derive.js').Transaction|null>} getTransaction
 * @property {(input: object) => Promise<import('./derive.js').Transaction>} addTransaction
 * @property {(id: string, patch: object) => Promise<import('./derive.js').Transaction>} updateTransaction
 * @property {(id: string) => Promise<void>} deleteTransaction  soft delete
 * @property {(id: string) => Promise<import('./derive.js').Transaction>} reverseTransaction
 * @property {() => Promise<string[]>} listMonths  local-time keys, newest first
 * @property {() => Promise<object[]>} listCustomers
 * @property {(name: string) => Promise<object>} findOrCreateCustomer
 * @property {() => Promise<object[]>} customerBalances  owing only, largest first
 * @property {() => Promise<number>} totalOwedCents
 * @property {(month: string) => Promise<object>} monthSummary
 * @property {() => Promise<object>} getSettings
 * @property {(patch: object) => Promise<object>} saveSettings
 * @property {() => Promise<{transactions: object[], customers: object[], changes: number}>} exportSnapshot
 *           one consistent read of everything the export writes, plus the
 *           change count that snapshot represents
 * @property {(changesExported: number) => Promise<object>} markExported
 *           stamps the backup and discounts the changes that reached the file
 */

/** @type {Repository|null} */
let current = null;

/** @param {Repository} repository */
export function setRepository(repository) {
  current = repository;
}

/** @returns {Repository} */
export function getRepository() {
  if (!current) throw new Error('Repository not initialised — call setRepository() at startup');
  return current;
}

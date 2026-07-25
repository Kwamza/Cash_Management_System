import Dexie from 'dexie';

/**
 * The IndexedDB schema (ADR 003 D3, implementation plan §3).
 *
 * This is the whole of the system of record. There is no server (ADR 005 D1),
 * so what is in this database is the ledger — which is also why ADR 005 D3
 * makes the spreadsheet export the backup.
 *
 * Only indexed fields are listed. Dexie stores the whole object regardless, so
 * `description`, `price_cents`, `paid_cents`, `recorded_by` and the rest are
 * present without being named here.
 */
export function createDb(name = 'cash-management-system') {
  const db = new Dexie(name);

  // Version 1 as originally specified in plan §3.1. Kept so that any database
  // already created on this schema upgrades cleanly rather than erroring.
  db.version(1).stores({
    transactions: 'id, occurred_at, kind, customer_id, deleted_at',
    customers: 'id, &name_key',
    settings: 'id',
  });

  /*
   * Version 2 drops the secondary indexes on `transactions`. Nothing ever
   * queried them: every read here loads the table and filters in JavaScript,
   * because the derivations need every row anyway and month bucketing happens
   * in local time while `occurred_at` is stored in UTC.
   *
   * `deleted_at` was worse than merely unused. IndexedDB omits records whose
   * indexed value is null, so that index only ever contained *deleted* rows —
   * it could never answer the one question its name suggests. Keeping it would
   * mislead the next person reading this file.
   *
   * Add an index back the day a query needs one, in a version 3.
   */
  db.version(2).stores({
    transactions: 'id',

    // `&` makes name_key unique, and this one is genuinely used —
    // findOrCreateCustomer looks up by it. ADR 001 D3 identified the defect:
    // the old program matched customers by case-sensitive equality, so one
    // person typed two ways became two debtors and their balance was split
    // across both. This makes that a constraint the database refuses to break,
    // rather than a rule the code has to remember.
    customers: 'id, &name_key',

    // A single row, keyed 'app'. Kept in a table rather than localStorage so
    // presets and the export timestamp live and travel with the ledger.
    settings: 'id',
  });

  return db;
}

/** The primary key of the one settings row. */
export const SETTINGS_ID = 'app';

/** True when no ledger has been started yet — the state the app ships in. */
export async function isEmpty(db) {
  const [transactions, customers] = await Promise.all([
    db.transactions.count(),
    db.customers.count(),
  ]);
  return transactions === 0 && customers === 0;
}

/**
 * Development helpers, used only by the dev seeding in main.jsx.
 *
 * `load` writes rows straight to the tables rather than going through
 * `addTransaction`, which is deliberate: seed rows are not unexported work, so
 * they must not move `changes_since_export` (see rows.js).
 */
export async function wipe(db) {
  await db.transaction('rw', db.transactions, db.customers, db.settings, async () => {
    await Promise.all([db.transactions.clear(), db.customers.clear(), db.settings.clear()]);
  });
}

export async function load(db, { transactions = [], customers = [] }) {
  await db.transaction('rw', db.transactions, db.customers, async () => {
    await Promise.all([db.transactions.bulkAdd(transactions), db.customers.bulkAdd(customers)]);
  });
}

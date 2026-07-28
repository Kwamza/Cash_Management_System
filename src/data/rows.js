/**
 * Row construction and invariants, shared by every repository implementation.
 *
 * Lives outside the implementations so that swapping in-memory for Dexie in
 * Phase 4 cannot quietly change what a valid row is.
 *
 * The six forward-compatibility practices from ADR 005 D6 are applied here in
 * one place: UUID keys, created_at/updated_at in UTC, integer cents,
 * recorded_by, and soft delete.
 */

import { newId } from '../lib/id.js';
import { owedOf } from './derive.js';

/** ADR 001 D6 — one user today; the column exists so staff can be added later. */
export const RECORDED_BY = 'kwamza';

/**
 * ADR 004 D3 — presets fixed, all multiples of R15, editable in settings.
 *
 * `changes_since_export` counts every local change that would alter a generated
 * spreadsheet — additions, edits, deletions and reversals — not just new
 * entries. It drives the backup nudge, and under ADR 005 D3 the export is the
 * only copy of this data that leaves the phone, so it errs towards nudging
 * early: a delete still counts, even though it can cancel out an earlier add.
 *
 * Development seed data does not count. It is built through `buildTransaction`
 * rather than the repository's `addTransaction`, so a seeded store opens at
 * zero — the counter measures *unexported work*, and fabricated rows that will
 * never be exported are not work.
 */
export const DEFAULT_SETTINGS = Object.freeze({
  preset_cents: [1500, 3000, 4500, 6000],
  last_exported_at: null,
  changes_since_export: 0,

  /*
   * Who the app greets. Null means nobody has been asked yet, which is the
   * first-run state — `App.jsx` asks before showing the ledger and never asks
   * again.
   *
   * Deliberately *not* wired to `RECORDED_BY` above. That column attributes a
   * transaction to whoever entered it (ADR 001 D6), and rows already written
   * carry the old value; letting a rename rewrite the greeting is harmless,
   * letting it disagree with history is not. They stay separate until there is
   * more than one person, which is the point at which D6's column earns its
   * keep.
   */
  owner_name: null,

  /*
   * The lock (ADR 010). Null means no PIN set, which is what the app ships as —
   * a shop ledger that demands a PIN before the owner has decided they want one
   * is an obstacle, not a safeguard.
   *
   * Stored here rather than in localStorage so it shares the ledger's fate: the
   * PIN protects this database, and a lock that outlived the data it guards (or
   * was cleared while the data survived) would be confusing in both directions.
   * Both fields are hex from `lib/pin.js`; neither is ever exported, since
   * `exportRows.js` writes transactions and customers only.
   */
  pin_hash: null,
  pin_salt: null,
});

/** Settings is a table like any other, so it carries timestamps too (ADR 005 D6). */
export function buildSettings(overrides = {}) {
  const stamp = nowIso();
  return { ...DEFAULT_SETTINGS, created_at: stamp, updated_at: stamp, ...overrides };
}

/**
 * What is left on the counter after a backup covering `exported` changes.
 *
 * Not simply zero. The export reads the ledger, builds a file, and only then
 * stamps — and a write can land in between, from a second tab or while the
 * share sheet is open. Zeroing would report that row as backed up when it is
 * not in the file, and the nudge would then stay silent about a row with no
 * copy anywhere. Since the whole point of this counter is to be trustworthy
 * about what has left the phone, it errs towards still asking.
 *
 * A missing or nonsensical count falls back to clearing, which is the old
 * behaviour: a backup that has already succeeded should not fail on its
 * bookkeeping.
 */
export function remainingChanges(current, exported) {
  const covered = Number.isInteger(exported) && exported >= 0 ? exported : current;
  return Math.max(0, current - covered);
}

/**
 * Check a settings patch before it is written, whichever engine is storing it.
 *
 * Applied at the repository boundary rather than in the settings screen, so the
 * guarantee does not depend on which caller happens to be writing — the same
 * reasoning that puts `normaliseSale` behind `addTransaction` instead of in the
 * sale sheet. Two screens now write the name (first run and settings), which is
 * exactly the situation this placement exists for.
 */
export function validateSettingsPatch(patch = {}) {
  let checked = patch;
  if ('preset_cents' in checked) {
    checked = { ...checked, preset_cents: normalisePresets(checked.preset_cents) };
  }
  if ('owner_name' in checked) {
    checked = { ...checked, owner_name: normaliseName(checked.owner_name) };
  }
  return checked;
}

/** Long enough for a name, short enough not to wrap the Home header. */
export const MAX_NAME_LENGTH = 24;

/**
 * Tidy the name the app greets someone by.
 *
 * Trimmed, because a trailing space is invisible in a text field and visible in
 * "Welcome back, Kwamza  👋". Collapsed inside for the same reason.
 *
 * Empty is rejected rather than stored as null: null is the first-run state
 * that makes the app *ask*, and letting a blank field write it back would send
 * the owner round the welcome screen again with no explanation of why.
 */
export function normaliseName(value) {
  if (typeof value !== 'string') throw new Error('A name must be text');

  const name = value.trim().replace(/\s+/g, ' ');
  if (name.length === 0) throw new Error('Please enter a name');
  if (name.length > MAX_NAME_LENGTH) {
    throw new Error(`A name can be at most ${MAX_NAME_LENGTH} characters`);
  }
  return name;
}

/** ADR 004 D3 — four buttons, fixed positions. */
export const PRESET_COUNT = 4;

/**
 * Validate the preset amounts before they are stored (ADR 004 D3).
 *
 * Exactly four, each a positive whole number of cents, **in the order given**.
 * The order matters: ADR 004 D3 chose fixed positions deliberately, because
 * buttons that move under the thumb invite mis-taps on an action repeated 5–16
 * times a day. So these are four numbered slots, not a set to be sorted.
 *
 * Deliberately does *not* require multiples of R15. Every current preset is one,
 * but that is a property of today's prices — ADR 004 D3 states the values and
 * the update policy, not a divisibility rule, and enforcing one would block a
 * legitimate price change.
 */
export function normalisePresets(values) {
  if (!Array.isArray(values) || values.length !== PRESET_COUNT) {
    throw new Error(`Presets must be exactly ${PRESET_COUNT} amounts`);
  }
  return values.map((cents) => {
    assertCents(cents, 'preset');
    if (cents <= 0) throw new Error('A preset amount must be more than R0');
    return cents;
  });
}

const KINDS = new Set(['sale', 'expense', 'repayment', 'reversal']);

/** Now, as a UTC ISO string. */
export const nowIso = () => new Date().toISOString();

/**
 * Case- and whitespace-insensitive key for a customer name.
 *
 * ADR 001 D3 — the old program matched customers by case-sensitive string
 * equality, so a name typed with different capitalisation in different months
 * became two debtors and the money owed was split across both. This is the
 * unique index that makes that impossible.
 */
export const nameKey = (name) => name.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Build a complete, valid transaction row from user input.
 *
 * @param {object} input
 * @param {'sale'|'expense'|'repayment'} input.kind
 * @param {number} input.paid_cents        cash that moved
 * @param {number} [input.price_cents]     sale only
 * @param {string} [input.customer_id]
 * @param {string} [input.description]
 * @param {string} [input.occurred_at]     defaults to now
 * @returns {import('./derive.js').Transaction}
 */
export function buildTransaction(input) {
  const kind = input.kind;
  if (!KINDS.has(kind) || kind === 'reversal') {
    throw new Error(`buildTransaction: expected sale, expense or repayment, got ${kind}`);
  }

  assertCents(input.paid_cents, 'paid_cents');
  let paid = input.paid_cents;
  let price = null;
  let customerId = input.customer_id ?? null;

  if (kind === 'sale') {
    assertCents(input.price_cents, 'price_cents');
    price = input.price_cents;
    if (price <= 0) throw new Error('A sale needs a price above zero');
    if (paid < 0) throw new Error('Paid cannot be negative');
    ({ paid_cents: paid, customer_id: customerId } = normaliseSale(price, paid, customerId));
  }

  if (kind === 'expense') {
    if (paid <= 0) throw new Error('An expense needs an amount above zero');
    customerId = null;
  }

  if (kind === 'repayment') {
    if (paid <= 0) throw new Error('A repayment needs an amount above zero');
    if (!customerId) throw new Error('A repayment needs a customer');
  }

  const at = input.occurred_at ?? nowIso();
  const stamp = nowIso();

  return {
    id: newId(),
    occurred_at: at,
    kind,
    description: (input.description ?? '').trim() || defaultDescription(kind),
    price_cents: price,
    paid_cents: paid,
    customer_id: customerId,
    reverses_id: null,
    reverses_kind: null,
    recorded_by: RECORDED_BY,
    created_at: stamp,
    updated_at: stamp,
    deleted_at: null,
  };
}

/**
 * Build the reversal of an existing row (ADR 005 D4 — corrections the owner
 * wants left visible, rather than a silent edit).
 *
 * Values are stored negated, which is what makes the derivations in derive.js
 * and the Excel export columns (plan §4.1) sum correctly without special cases.
 */
export function buildReversal(source) {
  if (source.kind === 'reversal') throw new Error('Cannot reverse a reversal');
  const stamp = nowIso();
  return {
    id: newId(),
    occurred_at: stamp,
    kind: 'reversal',
    description: `Reversal — ${source.description}`,
    price_cents: source.price_cents === null ? null : -source.price_cents,
    paid_cents: -source.paid_cents,
    customer_id: source.customer_id,
    reverses_id: source.id,
    reverses_kind: source.kind,
    recorded_by: RECORDED_BY,
    created_at: stamp,
    updated_at: stamp,
    deleted_at: null,
  };
}

/** @param {string} name as typed by the user */
export function buildCustomer(name) {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('A customer needs a name');
  const stamp = nowIso();
  return {
    id: newId(),
    name: trimmed,
    name_key: nameKey(trimmed),
    created_at: stamp,
    updated_at: stamp,
    deleted_at: null,
  };
}

/**
 * The customer a sale should carry (ADR 008 D1).
 *
 * A customer is attached to a sale only while it carries a balance: with debt
 * the name is required (ADR 002 D5), without debt there is nothing to collect
 * and the field is null. So `customer_id != null` on a sale means exactly one
 * thing — this sale has an outstanding balance.
 *
 * Called by both the create and the edit path, because the two disagreeing is
 * precisely the defect this replaces.
 */
export function saleCustomer(priceCents, paidCents, customerId) {
  if (owedOf(priceCents, paidCents) === 0) return null;
  if (!customerId) throw new Error('A sale with an unpaid balance needs a customer');
  return customerId;
}

/**
 * Normalise a sale's paid amount and customer together.
 *
 * ADR 002 D1 — overpayment is change given, not credit, and explicitly "not
 * modelled". Handing over R20 for a R15 item means R5 goes straight back across
 * the counter, so the shop keeps R15 and that is what the row records. Storing
 * the R20 would inflate income above what was actually taken, and would put the
 * Summary figures at odds with the Excel export, which writes the price for an
 * overpaid sale (implementation plan §4.1).
 *
 * The confirm sheet still shows "Change to give" — that is a prompt for the
 * person at the counter, not a fact about the ledger.
 */
export function normaliseSale(priceCents, paidCents, customerId) {
  const paid = Math.min(paidCents, priceCents);
  return { paid_cents: paid, customer_id: saleCustomer(priceCents, paid, customerId) };
}

/**
 * The same rule for a repayment: only the money that actually settles debt is
 * recorded.
 *
 * Handing over R20 against a R6 balance means R14 goes back as change, exactly
 * as it would on a sale (ADR 002 D1). Recording the full R20 would inflate
 * income and — because the export writes a repayment as `Loan = −amount`
 * (implementation plan §4.1) — would drive the Loan column below zero, so the
 * spreadsheet would claim the shop owes the customer money.
 *
 * The outstanding balance is derived, so the caller supplies it: this rule
 * lives here beside the sale rule, and the repository looks the figure up.
 */
export function normaliseRepayment(paidCents, outstandingCents) {
  if (outstandingCents <= 0) throw new Error('This customer does not owe you anything');
  return Math.min(paidCents, outstandingCents);
}

/**
 * Re-validate a row after an edit (ADR 005 D4 permits editing anything).
 * Applies the same rules as creation, so an edited row is indistinguishable
 * from one entered that way.
 */
export function validateEdited(tx) {
  if (tx.kind !== 'sale') return tx;
  return { ...tx, ...normaliseSale(tx.price_cents, tx.paid_cents, tx.customer_id) };
}

/*
 * ADR 007 — a reversal pair is a completed historical statement. A reversal
 * holds a negated *snapshot* of its source, so letting either half move
 * afterwards desynchronises the pair and corrupts the income and expense
 * figures on the Home screen and in the export.
 *
 * These narrow ADR 005 D4 only within a reversal pair. Every other row stays
 * freely editable and deletable.
 */

/** ADR 007 D1 — neither half of a reversal pair may be edited. */
export function assertEditable(row, reversedIdSet) {
  if (row.kind === 'reversal') {
    throw new Error('A reversal cannot be edited. Delete it to undo the reversal.');
  }
  if (reversedIdSet.has(row.id)) {
    throw new Error('This entry has been reversed. Record a new entry instead of editing it.');
  }
}

/**
 * ADR 007 D1 — a reversed row may not be deleted.
 * ADR 007 D2 — but the reversal itself may be, and that is the undo.
 */
export function assertDeletable(row, reversedIdSet) {
  if (row.kind === 'reversal') return;
  if (reversedIdSet.has(row.id)) {
    throw new Error('This entry has been reversed. Delete the reversal to undo it.');
  }
}

/**
 * ADR 007 D1 — reversing twice would negate the row twice over, leaving income
 * below zero. Implied by the pair being a completed statement.
 */
export function assertReversible(row, reversedIdSet) {
  if (row.kind === 'reversal') {
    throw new Error('Cannot reverse a reversal. Delete it to undo the reversal.');
  }
  if (reversedIdSet.has(row.id)) {
    throw new Error('This entry has already been reversed.');
  }
}

function defaultDescription(kind) {
  if (kind === 'sale') return 'Sale';
  if (kind === 'repayment') return 'Repayment';
  return 'Expense';
}

function assertCents(value, field) {
  if (!Number.isInteger(value)) {
    throw new TypeError(`${field} must be integer cents, got ${JSON.stringify(value)}`);
  }
}

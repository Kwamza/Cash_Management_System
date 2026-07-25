# ADR 007 — Reversal pairs are frozen

**Date:** 2026-07-25
**Status:** Accepted
**Owner:** Kwamza
**Narrows:** [ADR 005](005-offline-only-first.md) Decision 4

## Context

ADR 005 Decision 4 replaced ADR 004 Decision 2's "immutable once synced" with
free edit and delete, on the grounds that with no server there is no sync
boundary at which immutability could begin. It kept reversal entries available
for corrections the owner wants left visible.

Those two provisions were never reconciled. A reversal stores a **negated
snapshot** of its source at the moment it is written, and nothing then stops the
source from changing underneath it.

Found during the Phase 1 review and verified against the built code:

| Action | Expected | Actual |
|---|---|---|
| Reverse a R15 sale that was paid R9 | income R0 | R0 ✓ |
| …then edit that sale's paid amount to R10 | income R0 | **R1** |
| …or instead delete the reversed sale | income R0 | **−R9** |

Customer balances are unaffected, because the balance derivation drops a
reversed sale by id rather than by value. But **income, expenses and profit all
drift**, and the deletion case drives income negative — a sale that reduces
takings. Those are the figures on the Home screen (ADR 002 D8) and in the
spreadsheet export (ADR 005 D3).

This is not a coding error to be patched quietly. Any fix removes freedom that
ADR 005 Decision 4 explicitly granted, so it belongs in a decision record.

---

## Decision 1 — A reversed row and its reversal are both frozen

**Chosen:** Once a row has been reversed, neither the row nor its reversal may
be edited or deleted. Corrections after that point are made by recording a new
entry.

**Alternatives considered:**

- *Cascade the edit into the reversal* — keeps the figures correct without
  taking away any freedom. Rejected: it silently rewrites a row the owner wrote
  deliberately in order to leave a visible record. A reversal that changes
  retroactively is not an audit trail, and the owner would have no way to tell
  it had happened.
- *Drop reversals entirely and rely on free delete* — the simplest option, and
  arguably honest now that deletion is unrestricted. Rejected because ADR 005
  Decision 4 kept reversals on purpose: some corrections should stay visible
  rather than vanish.
- *Freeze after a time window rather than on reversal* — an arbitrary boundary
  of the kind ADR 005 Decision 4 already declined to invent.

**Rationale:** A reversal pair is a completed historical statement — *this
happened, and then it was undone.* Editing one half of that statement has no
coherent meaning. Freezing costs two guards at the repository boundary and
restores exactly the property the Summary figures and the export depend on.

It also matches what ADR 004 Decision 2 already assumed corrections would look
like: "a reversal entry plus a replacement." The replacement was always meant to
be a new row, not an edit of the old one.

**Consequences:**

- `updateTransaction` and `deleteTransaction` reject a row that has been
  reversed, and reject any row that *is* a reversal.
- **A row cannot be reversed twice.** Not stated when this ADR was drafted, and
  added during implementation: a second reversal negates the row a second time,
  leaving income below zero. It follows directly from the pair being a completed
  statement, and is guarded alongside the other two.
- An edit cannot rewrite a row's `kind`, `reverses_id` or `reverses_kind`.
  Editing those would break the pairing the rest of this ADR rests on. Amounts,
  description, customer and date remain editable; to change what a row *is*,
  delete it and record a new one.
- The Ledger must show why Edit and Delete are unavailable on those rows, or it
  reads as a bug (Phase 3). This pairs with the requirement already carried
  forward from ADR 004 Decision 2 that reversals be visually paired with what
  they reverse.
- **Cost:** correcting an already-reversed entry takes a new entry rather than
  an edit. Expected to be rare — reversal is itself the uncommon path, since
  ADR 005 Decision 4 makes plain deletion available for ordinary mistakes.
- Free edit and delete remain untouched for every row that is not part of a
  reversal pair, which is nearly all of them.

---

## Decision 2 — Deleting a reversal undoes the reversal

**Chosen:** A reversal may be deleted. Doing so unfreezes its source row and
restores the figures to what they were before the reversal was written.

**Rationale:** Decision 1 on its own would make a mis-tapped **Reverse**
permanent, which is a worse failure than the one being fixed. Since the reversal
is the row the owner just added, removing it is the natural undo, and it is
already correct in the current code — verified: deleting the reversal restores
income to R9 and the customer balance to R6.

**Consequences:**

- "Delete" on a reversal means "undo this reversal"; the Ledger should label it
  that way rather than as a generic delete.
- This is the single exception to Decision 1, and the only deletion permitted
  anywhere in a reversal pair.
- Deleting a reversal is a local change like any other and counts towards the
  export nudge (ADR 005 D3).

---

## Status of narrowed decisions

| ADR | Decision | Status under this ADR |
|---|---|---|
| 005 | D4 — Free edit and delete, reversal option retained | Narrowed: unrestricted **except** within a reversal pair (D1, D2) |

**Unaffected:** everything else in ADR 005, and all of ADRs 001, 002, 003, 004
and 006.

## Open items

All resolved. See [ADR 008 — Open Items Resolved](008-open-items-resolved.md).

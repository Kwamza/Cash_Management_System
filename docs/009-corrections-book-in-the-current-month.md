# ADR 009 — Corrections are booked in the month they are made

**Date:** 2026-07-26
**Status:** Accepted
**Owner:** Kwamza
**Refines:** [ADR 002](002-design-decisions.md) Decision 8 · the Phase 1 review's
`saleCount` fix
**Prompted by:** the Phase 5 review

## Context

A reversal carries the time it was *written*, not the time of the row it
reverses — established during Phase 3, where it drove how the Ledger pairs the
two rows. So a sale recorded in June and reversed in July produces two rows in
two different months.

`summarise` never decided what that should mean, and ended up doing two
different things at once. Reproduced against the built code, reversing a June
credit sale (price R15, paid R9) in July:

| | Sales | Income | Credit given |
|---|---|---|---|
| June | **1** | R9 | R6 |
| July | 0 | **−R9** | **−R6** |

The money figures book the correction in July, because `incomeCents` includes
the reversal's negated amount and the reversal is a July row. `saleCount` does
the opposite: it drops the sale from June, because it excludes any sale that
some reversal cancels.

Except it does not, here. `saleCount` computes that exclusion set from **the
month's own rows**, so June cannot see a reversal that lives in July, and counts
the sale anyway. June therefore reports a sale that was voided — contradicting
the intent recorded in the code itself, *"A reversed sale did not happen, so it
is not counted"*, which is the Phase 1 review's fix. That fix is correct only
when both halves of the pair fall in the same month, which is the only case it
was tested against.

The same-month case still behaves: 0 sales, R0 income.

The Credit tab and the spreadsheet are **not affected** — both derive their
reversal set from the whole ledger, and the Phase 5 exit criterion still
reconciles at R0 owed against R0 in the Loan column. This is a reporting
question, not a correctness one.

It surfaced now because Phase 5 put `saleCount` on screen for the first time.
Choosing between the two behaviours changes what a monthly figure means, so it
belongs in a decision record rather than in a patch.

---

## Decision 1 — A reversal is reported in the month it was recorded

**Chosen:** The effect of a reversal falls in the month the reversal was
written. The month of the row it reverses is left as it was. `saleCount` moves
to match the money figures rather than the other way round: a month's sale count
is its sales, less the reversals-of-sales recorded in that same month.

Under this rule the example above reads June: 1 sale, R9 income, R6 given —
and July: −1 sale, −R9 income, −R6 given. The same-month case is unchanged at 0
and R0, because both rows land in the same bucket and cancel there.

**Alternatives considered:**

- *Restate the original month* — drop a reversed sale from June entirely, so
  June reports 0 sales and R0 income and July shows nothing. This is the more
  intuitive reading of "it did not happen", and it is what the `saleCount`
  comment already claims to do. Rejected for three reasons. It makes a month's
  figures depend on rows outside that month, so `summarise` stops being a
  function of the rows it is given — which is exactly the shape that allowed
  this defect to exist unnoticed. It silently changes figures the owner may
  already have read, exported and sent to somebody. And the spreadsheet cannot
  follow it: each row is written to its own month's sheet (plan §4), so a
  restating app would disagree with its own export, breaking the reconciliation
  the Phase 5 gate rests on.
- *Force a reversal to carry its source's date*, so the pair always lands in one
  month. Rejected: back-dating a correction hides when it was noticed, and ADR
  007 Decision 1 treats the pair as a completed historical statement — *this
  happened, and then it was undone* — which is only true if the second half
  records when the undoing happened.

**Rationale:** This is ordinary bookkeeping. A closed period is not rewritten
when an error is found later; the correction is entered in the period it was
found. Three of the four figures already behave this way, so the change is to
make the fourth consistent rather than to introduce a new policy.

It also keeps the property that makes the figures cheap and testable: a month's
summary is a pure function of that month's rows. The restating alternative would
have required passing the whole ledger's reversal set into every month summary.

**Consequences:**

- `saleCount` becomes a net figure and **can be negative** in a month that
  contains corrections and little else. Accepted: it is the same property the
  money figures already have — July shows −R9 income — and a month whose only
  content is a correction should read as one.
- Past months' figures never change after the fact, so an exported spreadsheet
  stays a true record of what the app said at the time.
- `summarise` no longer needs `reversedIds` at all, and stays a pure function of
  the rows handed to it.
- The Summary screen and the export agree by construction, since both now place
  a reversal's effect on the month it was recorded in.

---

## Decision 2 — "Days traded" counts days the shop actually traded

**Chosen:** `activeDays` counts days carrying at least one entry that is **not**
a reversal. A day on which only corrections were recorded is not a day traded.

**Context:** currently every live row counts, so reversing a sale on a day when
nothing was sold still makes that day a trading day. Reproduced: a month holding
one sale on 5 July and its reversal, written on the 26th, reports **2 active
days** — the reversal is stamped when it is written, not when the sale happened,
so it lands on a day the shop may not have traded at all.

**Rationale:** The figure is labelled "Days traded" on the Summary screen and
ADR 002's context table uses "active days" to mean days the shop transacted —
71 of them across the archive. Bookkeeping is not trading. This also keeps the
per-day average beside it honest, since dividing takings by a day on which
nothing was sold understates it.

**Consequences:**

- A day whose sale was later reversed still counts. That day *was* traded; the
  correction is booked later, per Decision 1.
- Consistent with Decision 1 in not rewriting the past: removing the reversal's
  own day is about what a reversal *is*, not about restating the day it corrects.

---

## Status of refined decisions

| ADR | Decision | Status under this ADR |
|---|---|---|
| 002 | D8 — Dashboard content | Content unchanged; this defines what its month figures mean when a correction crosses a month boundary |
| 007 | D1, D2 — Reversal pairs are frozen | Unaffected. This says where a reversal is *reported*, not whether it may be written |

**Unaffected:** ADRs 001, 003, 004, 005, 006, 008, and the export specification
in plan §4, which already books every row on its own month's sheet.

## Implementation

Built, 2026-07-26, in `src/data/derive.js`:

- `saleTally(tx)` gives a row's contribution to the count — `1` for a sale, `−1`
  for a reversal of one — and `summarise` sums it. Shaped like `incomeCents` and
  `creditGivenCents` rather than like a filter, which is what puts the `−1` on
  the reversal's own month. `summarise` no longer uses `reversedIds`, and is now
  purely a function of the rows it is handed.
- `activeDays` drops reversals before bucketing by day.

Seven tests in `test/derive.test.js` cover the cross-month case specifically,
including the property that was broken: summing every month after a reversal now
reports no sale at all, where it previously reported one that did not happen.
The same-month case is kept as an explicit regression test, since it passes under
either policy and is the reason this survived the Phase 1 review.

The Credit tab and the export were never affected and still reconcile.

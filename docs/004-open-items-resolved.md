# ADR 004 — Open Items Resolved

**Date:** 2026-07-25
**Status:** Accepted
**Owner:** Kwamza
**Resolves:** open items left by [ADR 002](002-design-decisions.md) and
[ADR 003](003-technical-decisions.md)

---

## Decision 1 — Expense entry via a unified "+", alongside the presets

**Chosen:** A single "+" entry point on the Sell screen offering **sale /
expense / credit**. The R15/R30/R45/R60 preset buttons remain on the Sell screen
as the fast path; "+" handles everything else.

**Alternatives considered:**

- *Expense entry under the Summary tab only* — was the standing recommendation,
  on the grounds that expenses are ~1.8 entries/month against 5+ sales/day and
  therefore hadn't earned space on the most-used screen.
- *A dedicated secondary "Expense" button on Sell* — one tap, more clutter.
- *"+" replacing the presets entirely* — rejected explicitly. Would make a
  routine R15 sale four taps instead of two, contradicting ADR 002 Decision 2.

**Rationale:** Owner's preference for one consistent, discoverable entry point
for anything that isn't a preset tap. The collision with ADR 002 is avoided by
having the two coexist rather than substitute: presets stay the two-tap path for
the 82%+ case, and "+" absorbs expenses, credit, and non-preset amounts. This
also gives "Other" and "+" overlapping but distinct roles — see consequences.

**Consequences:**

- The Sell screen carries both preset buttons and a "+"; layout must make it
  obvious that presets are the primary action.
- "Other" (keypad, sale-only) and "+" (type picker) both lead to a custom-amount
  sale. Acceptable redundancy, but "+" → sale should land on the same keypad
  rather than a second, different form.

---

## Decision 2 — Deletable while pending, reversible once synced

**Chosen:** An entry that has not yet synced to Supabase can be deleted outright.
Once synced, it is immutable and corrections are made by writing a reversal entry
plus a replacement.

**Alternatives considered:**

- *Strict append-only always* — every fix is a reversal, even one made two
  seconds later. Strongest audit trail, busiest ledger.
- *Free edit and delete, spreadsheet-style* — most familiar, but breaks the
  append-only assumption that ADR 003 Decision 3's correctness argument rests on,
  and destroys the audit trail.

**Rationale:** Nearly all errors are noticed within seconds — a mis-tapped
preset — and for that case a clean delete is the right behaviour with the
simplest mental model. Immutability only needs to begin once a row has left the
device, which is also precisely when it starts to matter. Preserves the sync
correctness argument, because the local outbox is not yet part of the shared log.

**Consequences:**

- The Ledger must clearly distinguish pending from synced entries; the delete
  affordance appears only on the former.
- A pending row deleted before sync leaves no trace at all — intentional.
- Reversal entries must be visually paired with what they reverse, or the Ledger
  becomes confusing.
- Race condition to handle: sync completing while a delete is in flight. Resolve
  by checking sync state at the moment of deletion, not at render.

---

## Decision 3 — Presets fixed at R15 / R30 / R45 / R60, editable in settings

**Chosen:** Four buttons, fixed positions, all multiples of R15. Changed only
deliberately via a settings screen.

**This corrects ADR 002 Decision 3**, which specified R10/R15/R20/R30.

**Why the original was wrong:** those values came from aggregating all 14 months,
which averaged across a price change. Broken down by month:

| Month | Income amounts recorded |
|---|---|
| sept 2025 | R15 ×52, R30 ×24, R45 ×9, R60 ×6, R75 ×1, R70 ×1, R20 ×1 |
| oct 2025 | R45 ×1 |
| march 2026 | R15, R30, R60, R90, R165, R405 |

**R10 and R20 disappear entirely after August 2025.** Every amount since is a
multiple of R15, including R75, R90, R165 (11 × 15) and R405 (27 × 15).
R15/R30/R45/R60 covers ~97% of recent sales; the originally-specified set covers
~61% of them.

**Alternatives considered for the update policy:**

- *Auto-derived from recent activity* — adapts to price changes unaided, but
  buttons move under the thumb and invite mis-taps on an action repeated 5–16
  times daily.
- *Fixed, with the app suggesting swaps when usage drifts* — nicer, but extra
  machinery for a problem a settings screen solves in ten seconds.

**Rationale:** Price changes are events the owner knows about before the app
does. Stable button positions are a real asset at this entry frequency.

**Consequences:**

- Settings screen needed to edit the four values.
- Presets are hardcoded at first launch (ADR 003 Decision 7 means there is no
  history to derive them from anyway).
- **Lesson recorded:** derive defaults from *recent* behaviour, not lifetime
  aggregates. The all-months average concealed a pricing change and would have
  shipped the wrong four buttons.

---

## Decision 4 — Larger amounts use the keypad, not a quantity stepper

**Chosen:** Non-preset amounts are typed via "Other". No quantity multiplier.

**Alternative considered:** a quantity stepper in the confirm sheet, so R165
would be entered as "R15 × 11". Since every recent amount is a multiple of R15,
this would have covered the full range from a single unit button and captured
unit counts for free.

**Rationale:** Rejected on complexity. Bulk sales like R165 and R405 are rare —
two rows in the entire archive — so keypad entry is acceptable for them.

**Consequences:** Unit quantities are not recorded, so "units sold" analytics
remain unavailable. Consistent with ADR 002 Decision 3 (amounts, not products);
if products are ever introduced, revisit the stepper alongside them.

---

## Status of all open items

| Source | Item | Resolution |
|---|---|---|
| ADR 002 | Where expense entry lives | Unified "+" alongside presets (D1) |
| ADR 002 | Editing past entries | Delete pending, reverse synced (D2) |
| ADR 002 | Presets fixed or auto-derived | Fixed, editable in settings (D3) |
| ADR 003 | Preset values | R15/R30/R45/R60 — corrects ADR 002 D3 (D3) |
| ADR 003 | Ledger edit policy vs append-only | Resolved compatibly (D2) |

No open items remain. Next step is project scaffolding and the Supabase schema.

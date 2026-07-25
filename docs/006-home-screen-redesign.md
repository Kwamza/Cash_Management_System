# ADR 006 — Home screen: inline actions, summary below

**Date:** 2026-07-25
**Status:** Accepted
**Owner:** Kwamza
**Supersedes:** [ADR 002](002-design-decisions.md) Decision 2 and Decision 7
(partially), [ADR 004](004-open-items-resolved.md) Decision 1

## Context

ADR 002 Decision 2 put the four preset buttons and the dashboard together on a
"Sell" home tab. ADR 004 Decision 1 added a "+" for everything that wasn't a
preset tap, and explicitly rejected "+ replacing the presets entirely" on the
grounds that it would make a routine R15 sale four taps instead of two.

Those decisions were made against a screen map. This one was made against a
working mockup (`mockups/mockup.html`) opened on a phone, which is better
evidence.

---

## Decision 1 — The app's home screen is "Cash Management System"

**Chosen:** The first tab is **Home**, headed "Cash Management System" with a
welcome line beneath it. The Sell tab no longer exists as a concept.

**Rationale:** The app is a cash management system, not a till. Naming the home
screen after the app rather than after one of its actions makes the four tabs
read as a coherent whole, and the header is the natural place for the app's
identity on a screen that no longer leads with a single action.

**Consequences:**

- Bottom tabs become **Home · Ledger · Credit · Summary**. ADR 002 Decision 7's
  four-tab structure and rationale are otherwise unchanged.
- The welcome line is static text, not a data-driven greeting. There is one user
  (ADR 001 Decision 6); personalising it further would be machinery for nobody.

---

## Decision 2 — Transaction options live inline at the top; summary moves below

**Chosen:** The home screen reads, top to bottom:

1. **Add transaction** — three full-width option cards: **Sale · Expense ·
   Repayment**
2. **This month** — income, expenses, profit
3. **Owed to you** — total across all customers, tapping through to Credit

There is no floating "+" button.

**This supersedes ADR 004 Decision 1** (the unified "+") **and ADR 002
Decision 2** (dashboard and presets sharing the home screen).

**Alternatives considered:**

- *"+" opening a picker sheet* — ADR 004 Decision 1's design, and what the
  mockup implemented first. Rejected: the picker is a pure intermediary. Putting
  its three options on the page removes a tap and a modal for every entry type.
- *Presets on the home screen, per ADR 002 Decision 2* — rejected in favour of a
  single consistent entry point for all three transaction kinds, rather than one
  fast path for sales and a different mechanism for everything else.

**Rationale:** ADR 004 Decision 1 was right that there should be one
discoverable entry point for recording anything. It was wrong that the entry
point had to be a button that opens a sheet. Rendering the same three options
directly on the home screen satisfies the intent and is strictly faster.

The tap-count objection that ADR 004 Decision 1 raised against replacing the
presets does not apply here. That objection assumed **+ → type picker → preset →
confirm** (four taps). The inline list removes the first step, so a routine sale
is **Sale → R15 → Save** — three taps, one more than ADR 002 Decision 2's design
and one fewer than the arrangement ADR 004 rejected.

**Consequences — accepted knowingly:**

- **A routine sale costs one more tap than the original design.** At 5–16 sales
  a day this is a real, if small, ongoing cost, accepted in exchange for a
  uniform entry path and a cleaner home screen.
- The month figures and total owed sit **below** the action block, reversing
  ADR 002 Decision 8's implied prominence. The content and ordering of those
  figures relative to each other are unchanged; they are simply no longer the
  first thing on the screen. Both blocks still fit above the fold on a phone.
- Expenses and repayments each gain a tap over a hypothetical dedicated button,
  which is irrelevant at ~1.8 expenses a month.

---

## Decision 3 — Preset amounts live in the sale sheet

**Chosen:** Choosing **Sale** opens a bottom sheet containing the four preset
buttons (R15 / R30 / R45 / R60) and an **Other amount** button. Tapping "Other"
replaces that sheet in place with the keypad. Either path leads to the existing
confirm sheet.

**Rationale:** The presets have to live somewhere once they leave the home
screen, and the sheet that opens on "Sale" is the only screen where an amount is
being chosen. Swapping the sheet's contents for the keypad rather than stacking
a second sheet keeps the flow one layer deep.

**Consequences:**

- ADR 004 Decision 1's noted redundancy — "Other" and "+" both leading to a
  custom-amount sale — is resolved by construction. There is now exactly one
  route to the keypad.
- ADR 004 Decision 3 (values fixed at R15/R30/R45/R60, editable in settings) and
  Decision 4 (keypad, no quantity stepper) are unaffected.
- ADR 002 Decision 4's confirm sheet is unchanged and remains the input surface
  for the paid amount.

---

## Status of superseded decisions

| ADR | Decision | Status under this ADR |
|---|---|---|
| 002 | D2 — Dashboard and presets share the home screen | Superseded by D2 |
| 002 | D7 — Tabs: Sell · Ledger · Credit · Summary | "Sell" renamed "Home" (D1); structure stands |
| 002 | D8 — Dashboard content | Content stands; now sits below the action block (D2) |
| 004 | D1 — Unified "+" alongside presets | Superseded by D2 |

**Unaffected:** ADR 002 Decisions 1, 3, 4, 5, 6, 9 · ADR 004 Decisions 3, 4 ·
all of ADR 005. (ADR 004 Decision 2 was already superseded by ADR 005
Decision 4 and is not revived here.)

## Reference implementation

`mockups/mockup.html` — throwaway HTML, no build step, fake data. It is the
visual and interaction reference for the build, not code to be reused.

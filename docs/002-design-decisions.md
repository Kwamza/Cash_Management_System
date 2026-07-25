# ADR 002 — Mobile Transaction Keeper: Design Decisions

**Date:** 2026-07-25
**Status:** Accepted
**Owner:** Kwamza
**Follows:** [ADR 001 — Architecture](001-mobile-app-architecture.md)

## Context

Design choices were made against the actual usage recorded in `transactions.xlsx`
(397 rows, May 2025 – March 2026), not assumptions:

| Finding | Figure |
|---|---|
| Rows that are a sale (`Purcase`) | 327 of 397 — **82%** |
| Income amounts R10 / R15 / R20 / R30 | ~82% of all income entries |
| Most frequent single amount | R15, recorded 133 times |
| Expense rows | ~25 in 14 months, R100–R315 |
| Credit rows | ~35, across 19 distinct customers |
| Entries per active day | median 5, busiest 16 |
| Active days | 71 |

The shape of the workload is extremely lopsided: one action dominates, at small
repeated amounts, several times a day. The design is weighted accordingly.

---

## Decision 1 — Sales are (price, paid) pairs, not a single amount

**Chosen:** A sale records the **price** of the item and the **amount actually
paid** as two separate values. The difference is debt attached to a named
customer. It remains one transaction.

**Example:** customer wants a R15 item, hands over R9.
→ one sale: `price 15, paid 9, owed 6, customer: <name>`.

**Rationale:** This is how the business actually runs, and the pattern is
already latent in the existing file — a credit row dated 2025-09-05 carries Income 75
and Loan 15, i.e. a R90 sale settled R75 now, R15 later. `Budget.py` had no way
to express this, so it was recorded as a credit row that loses the connection to
the sale.

**Consequences:**

- Supersedes the flat `Income` / `Loan` column split for new entries; the Excel
  export still derives those columns for continuity.
- Every screen showing a sale must be able to show a partial state.
- Overpayment (paid > price) is treated as change given, not as credit to the
  customer. Not modelled.

---

## Decision 2 — Home screen is a dashboard with quick-sell presets on it

**Chosen:** A hybrid. The home tab shows the analytics block **and** the preset
amount buttons — not one or the other.

**Alternatives considered:**

- *Presets only, dashboard elsewhere* — fastest possible entry, but Kwamza
  explicitly wants the numbers visible on open.
- *Dashboard only, "+" to record* — burying the 82% action behind a button is
  the wrong trade at 5–16 entries a day.

**Rationale:** These aren't in conflict. The presets are four buttons; the
dashboard is a few figures. Both fit above the fold on a phone. Recording stays
a two-tap action while the numbers stay in sight.

---

## Decision 3 — Presets are amounts, not named products

**Chosen:** Buttons show **R15 / R30 / R45 / R60**, plus "Other" for the keypad.
Values are fixed (see ADR 004 Decision 3).

> **Revised 2026-07-25.** This originally read R10 / R15 / R20 / R30, derived
> from all 14 months of history. That was wrong — it averaged over a price
> change. See ADR 004 Decision 3 for the corrected figures.

**Alternative considered:** Named products with prices, which would unlock
best-seller and per-product margin analytics.

**Rationale:** Rejected for now on setup cost — it requires cataloguing the
product range before the app is usable, and the range appears to change. Amounts
match the existing data exactly and require no upfront work.

**Consequences:** Analytics are limited to totals and trends; no per-product
breakdown. Adding products later is additive (a nullable `product_id` on
transactions) and does not invalidate historical rows.

---

## Decision 4 — Confirm dialog on every entry

**Chosen:** Tapping a preset opens a confirmation sheet pre-filled with
`Price: R15 / Paid: R15`, which is also where Paid is edited down for a partial
payment.

**Alternatives considered:**

- *Instant save with a 5-second Undo bar* — fewer taps, but leaves no natural
  place to capture a partial payment, which Decision 1 makes a first-class case.
- *Instant save, no undo* — fastest, no correction path.

**Rationale:** Given Decision 1, a confirmation step is not overhead — it is the
input surface for the paid amount. The full-payment path stays two taps
(preset → confirm) because Paid defaults to the full price. Also protects
against pocket-taps on large buttons.

---

## Decision 5 — A customer is always required for unpaid balance

**Chosen:** A sale cannot be saved with `paid < price` unless a customer is
selected or created.

**Alternatives considered:** an "Unknown" debtor option, or a threshold below
which the shortfall is silently written off.

**Rationale:** Debt with no name attached is not collectable. The current file
demonstrates the drift this prevents — two customers were each recorded under
two spellings of their own name, so the true balance is already wrong.

**Consequences:** Adding a customer must be fast and inline (a single field in
the confirm sheet), or the requirement will be worked around.

---

## Decision 6 — Repayments apply to the customer's total balance

**Chosen:** A repayment reduces the customer's overall outstanding balance,
oldest debt first. Payments are not matched to individual sales by the user.

**Alternative considered:** selecting which specific sale a payment clears.

**Rationale:** Matches how the debt is actually discussed ("he owes me R21").
Per-sale allocation adds taps and decisions at the counter for precision that
serves no purpose here. FIFO application is applied automatically, so per-sale
history is still derivable if ever needed.

---

## Decision 7 — Bottom tab navigation

**Chosen:** Four tabs — **Sell** (dashboard + presets) · **Ledger** · **Credit**
· **Summary**.

**Alternatives considered:** a single scrolling screen, or a sell screen with a
menu.

**Rationale:** Thumb-reachable and one tap to anything. Credit needs real
estate — 19 customers with balances is a list, not a strip — and it is the
weakest part of the current app.

---

## Decision 8 — Dashboard content

**Chosen, in order:**

1. **This month** — income, expenses, profit/loss.
2. **Total money owed** to you across all customers, tapping through to Credit.

**Explicitly deferred:** a today-only block, and trend charts.

**Rationale:** Month-level figures replace the existing "Monthly summary" menu
option, and total owed is the number most at risk of being wrong today. Charts
were not selected; they can be added to Summary later without disturbing this.

---

## Decision 9 — Theme follows the phone's system setting

**Chosen:** Light and dark themes, following the OS, built light-first with
high contrast.

**Rationale:** Sunlight readability matters if any selling happens outdoors or
near a window; following the system avoids fighting it at night.

---

## Resulting screen map

```
+- Sell (home) ---------------+   +- Confirm sheet -------------+
|  This month                 |   |  Price   R15                |
|    Income   R -             |   |  Paid  [ R15 ]  <- editable |
|    Expenses R -             |   |  ------------------------   |
|    Profit   R -             |   |  Owed    R0                 |
|                             |   |  Customer  (if owed > 0)    |
|  Owed to you   R -      >   |   |                             |
|                             |   |      [ Cancel ]  [ Save ]   |
|  [  R15  ] [  R30  ]        |   +-----------------------------+
|  [  R45  ] [  R60  ]        |
|                             |   Ledger  - all transactions, by month
|  [ Other ]            (+)   |   Credit  - customers + balances, repay
+-----------------------------+   Summary - month figures, add expense

Bottom tabs:  Sell | Ledger | Credit | Summary
(+) = unified entry point: sale / expense / credit
```

## Open design items

All three resolved. See [ADR 004 - Open Items Resolved](004-open-items-resolved.md).

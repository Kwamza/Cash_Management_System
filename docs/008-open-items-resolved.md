# ADR 008 — Open Items Resolved (Phase 1 review)

**Date:** 2026-07-25
**Status:** Accepted
**Owner:** Kwamza
**Resolves:** open items left by [ADR 007](007-reversal-pairs-are-frozen.md)

Both items surfaced during the Phase 1 code review rather than during design.
Neither was covered by an existing ADR, and the code had quietly picked an
answer to the first without one.

---

## Decision 1 — A sale carries a customer only while it carries a balance

**Chosen:** `customer_id` is set on a sale when, and only when, the sale has an
outstanding balance. A sale that is fully paid has `customer_id = null`,
whether it was entered that way or edited into that state.

So on a sale, `customer_id != null` means exactly one thing: **this sale has an
outstanding balance.**

**The defect this replaces:** the create path nulled the customer on a fully
paid sale; the edit path kept it. Two rows in identical states held different
data, and the rule could not be stated in a sentence.

**Alternatives considered:**

- *Keep the customer whenever it is known* — preserves who bought what, and
  would leave the door open to per-customer purchase history. Rejected on two
  grounds. `customer_id` would stop meaning "has debt", so every later query
  would have to test `owed > 0` as well — a quiet trap for future code. And the
  Ledger would print a customer's name beside fully-paid sales, which reads as
  *this person owes something*. ADR 002 Decision 3 already declined
  per-customer analytics on setup-cost grounds, so the upside is speculative.
- *Keep it only if the sale once had debt* — the existing asymmetry,
  formalised. Rejected: it is the inconsistency itself, given a name.

**Rationale:** ADR 002 Decision 5 attaches a customer to a sale for one reason —
debt with no name is not collectable. When the debt is gone, the reason is gone.

The information given up is smaller than it first appears. The confirm sheet
(ADR 002 Decision 4) only reveals the customer picker when `owed > 0`, so a
fully-paid sale can never acquire a customer at entry. The case arises solely
when a partial sale is edited up to fully paid — and under ADR 002 Decision 6 a
customer settling a debt is recorded as a separate repayment row, never as an
edit. Editing a partial sale to fully paid therefore means one thing in
practice: **the paid amount was mistyped and there was never a debt.**
Detaching the name is then correct, not lossy.

**Consequences:**

- One function, `saleCustomer`, applies the rule; both `buildTransaction` and
  `validateEdited` call it, so the two paths cannot diverge again.
- An edited row is indistinguishable from one entered the same way.
- Per-customer purchase history stays unavailable. Consistent with ADR 002
  Decision 3; if products are ever introduced, revisit both together.

---

## Decision 2 — Seed data uses no real debtor's name

**Chosen:** Development seed data uses names that appear nowhere in the archive:
Sipho, Lerato, Naledi, Kagiso, Bongi, Themba, Zanele.

**The problem:** the seed previously reused real customers' names against
fabricated balances, so a development screen showed a real person owing an
amount they did not owe.

**Alternatives considered:**

- *Obviously fake names ("Demo A", "Test Customer")* — impossible to mistake for
  real, but unrepresentative in length, which hides the layout problems seed
  data exists to expose.
- *Keep the archive names* — most realistic, and rejected for that reason.
  ADR 003 Decision 7 deliberately did not migrate the historical data; reusing
  the names implies it did, and a development screen showing invented figures
  against a real person's name is a way to become confused about real money.

**Rationale:** The seed exists to make the Ledger, Credit and Summary screens
judgeable at realistic volume. Names matter to that only through their length
and shape, not their identity. Choosing different names of the same character
keeps every benefit and removes the confusion.

**Consequences:**

- A test asserts no seed name collides with the ten real debtors, so this cannot
  regress silently.
- Seed data remains development-only and absent from the production bundle
  (ADR 003 Decision 7).

---

## Status of all open items

| Source | Item | Resolution |
|---|---|---|
| ADR 007 | Customer on fully-paid sales | Attached only while a balance exists (D1) |
| ADR 007 | Seed data using real debtor names | Replaced with non-archive names (D2) |

No open items remain across ADRs 001–008.

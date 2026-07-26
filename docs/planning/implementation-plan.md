# Implementation Plan — Cash Management System

**Date:** 2026-07-25
**Owner:** Kwamza
**Governed by:** ADRs [001](../001-mobile-app-architecture.md) ·
[002](../002-design-decisions.md) · [003](../003-technical-decisions.md) ·
[004](../004-open-items-resolved.md) · [005](../005-offline-only-first.md) ·
[006](../006-home-screen-redesign.md) ·
[007](../007-reversal-pairs-are-frozen.md) ·
[008](../008-open-items-resolved.md)
**Design reference:** `mockups/mockup.html`
**Progress tracked in:** [implementation-status.md](implementation-status.md)

---

## 1. What is being built

An offline-only, installable web app that records shop sales, expenses, and
customer credit on one phone, and exports the ledger to `.xlsx` in the layout of
the existing `transactions.xlsx`.

**Strategy:** local-first (no backend), UI-first behind a repository boundary,
developed against a seed script. Chosen in conversation on 2026-07-25 as a
combination of Option A (local-first) and Option F (UI-first, swappable
repository).

**Explicitly not being built** — these were superseded and appear here so nobody
implements them from a stale ADR:

| Not building | Superseded by |
|---|---|
| Supabase, Postgres, RLS | ADR 005 D1 |
| Email/password auth, JWT, sessions | ADR 005 D5 |
| Outbox queue, sync drainer, `synced_at` | ADR 005 D1 |
| Pending/synced badges in the Ledger | ADR 005 D4 |
| "Delete while pending, reverse once synced" rule | ADR 005 D4 |
| Floating "+" button and its picker sheet | ADR 006 D2 |
| Preset buttons on the home screen | ADR 006 D2 |
| A tab named "Sell" | ADR 006 D1 |
| Historical data migration from `transactions.xlsx` | ADR 003 D7 |

---

## 2. Decisions this plan needs before Phase 1

Three items are unresolved in the ADRs. Only the first blocks Phase 1.

**2.1 — JavaScript or TypeScript.** Not covered by any ADR. ADR 003 D1 chose
React specifically because "every question that will come up has already been
answered publicly" for a reader coming from beginner Python. TypeScript cuts
against that rationale, and its main benefit here — catching cents/Rand
confusion — is better bought with one small money module plus tests (§5.2).
**Recommendation: plain JavaScript.** Reversible later, file by file.

**2.2 — Does the PIN gate ship in v1?** (ADR 005 open item.) The phone's own
lock screen already protects the data. **Recommendation: no PIN in v1**, revisit
if the phone is ever handed to someone mid-sale.

**2.3 — Is an `.xlsx` importer built?** (ADR 005 open item.) Without it, the
export is a backup you can read but not restore. **Recommendation: not in v1**,
but keep it in view — it is also the bridge if Supabase is ever added
(ADR 005 D6).

---

## 3. Data model

Dexie over IndexedDB. Every table follows the six forward-compatibility
practices from ADR 005 D6 — UUID keys, `created_at`/`updated_at` in UTC, integer
cents, `recorded_by`, soft delete, and access only through the repository.

### 3.1 `transactions`

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | client-generated (`crypto.randomUUID()`) |
| `occurred_at` | ISO string, UTC | when it happened; drives month filtering |
| `kind` | `'sale'` \| `'expense'` \| `'repayment'` \| `'reversal'` | |
| `description` | string | free text; defaults per kind |
| `price_cents` | integer \| null | see per-kind semantics below |
| `paid_cents` | integer | cash that actually moved |
| `customer_id` | uuid \| null | required when a sale leaves a balance, and for every repayment |
| `reverses_id` | uuid \| null | set only on `kind='reversal'` |
| `reverses_kind` | kind \| null | what was reversed; lets a reversal be interpreted without a lookup |
| `recorded_by` | string | constant `'kwamza'` for now (ADR 001 D6) |
| `created_at` / `updated_at` | ISO UTC | |
| `deleted_at` | ISO UTC \| null | soft delete; all reads filter on this |

**Per-kind semantics** — the one place `price_cents` and `paid_cents` are
defined, so nothing else has to guess:

| kind | `price_cents` | `paid_cents` | Derived |
|---|---|---|---|
| `sale` | item price | cash received | `owed = max(0, price − paid)` |
| `expense` | null | amount paid out | — |
| `repayment` | null | amount received | reduces customer balance |
| `reversal` | negated from source | negated from source | mirrors `reverses_id` |

Overpayment is change given, never customer credit (ADR 002 D1) — so `owed`
floors at zero and a negative balance is unrepresentable by construction.

**Dexie index:** `id` only.

> *Revised during the Phase 4 review.* This originally specified
> `id, occurred_at, kind, customer_id, deleted_at`. None of those secondary
> indexes was ever queried — every read loads the table and filters in
> JavaScript, because the derivations need every row and month bucketing happens
> in local time while `occurred_at` is stored UTC. `deleted_at` was actively
> misleading: IndexedDB omits records whose indexed value is null, so it only
> ever contained *deleted* rows. Schema version 2 drops them; add one back in a
> version 3 the day a query needs it.

### 3.2 `customers`

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | |
| `name` | string | as typed, for display |
| `name_key` | string | `name.trim().toLowerCase()`, **unique index** |
| `created_at` / `updated_at` / `deleted_at` | ISO UTC | |

`name_key` is the fix for ADR 001 D3's identified defect — two customers were
each counted twice because their names had been typed with different
capitalisation, so four debtors existed where there were two. Adding a customer
looks up `name_key` first and returns the existing record on a match.

> **Phase 4 must declare `name_key` as an actual unique index in Dexie.** Until
> then the guarantee rests on `findOrCreateCustomer` being the only path that
> creates a customer — true today, but a convention rather than a constraint.
> This is the one place the defect ADR 001 D3 exists to prevent can be made
> structurally impossible, so it should be.

### 3.3 `settings`

Single row: `preset_cents` (array of four, default `[1500, 3000, 4500, 6000]`
per ADR 004 D3), `last_exported_at`, `changes_since_export`.

`changes_since_export` counts **every** local change that would alter a
generated spreadsheet — additions, edits, deletions and reversals — not just new
entries. Under ADR 005 D3 the export is the only copy that leaves the phone, so
it deliberately errs towards nudging early.

### 3.4 Balances are always derived, never stored

Per customer:

```
balance = Σ owed(sales)  −  Σ paid_cents(repayments)  ± reversals
```

ADR 005 D4 permits editing any entry, so a cached balance would silently go
stale on every edit. Repayments apply oldest-debt-first (ADR 002 D6), but the
FIFO allocation is **computed for display, not stored** — the ADR only requires
that per-sale history be derivable, which it is.

All day and month bucketing uses **local time**, never a slice of the stored UTC
timestamp. The shop is at UTC+2, so a sale at 01:00 carries a UTC date of the
previous day. `monthKey` is derived from `dayKey` so the two cannot disagree.

---

## 4. Excel export specification

Resolves the two gaps flagged during planning; neither was covered by an ADR.
Output preserves the archive layout exactly: one worksheet per month, columns
`Date | Description | Expense | Income | Loan` (ADR 001 D5, ADR 003 D5).

### 4.1 Row mapping

| Transaction | Description | Expense | Income | Loan |
|---|---|---|---|---|
| Sale, paid in full | `Purcase` | — | price | — |
| Sale, partial payment | `<name> credit` | — | paid | owed |
| Sale, overpaid | `Purcase` | — | price | — |
| Expense | user's text | amount | — | — |
| Repayment | `<name> repaid` | — | amount | **−amount** |
| Reversal | `Reversal — <original>` | negated | negated | negated |

**Loan, per row kind.** Added during Phase 5, because the table above is
ambiguous about reversals and the obvious reading is wrong:

| kind | Loan |
|---|---|
| `sale` | `owedOf(price_cents, paid_cents)` |
| `repayment` | `-paid_cents` |
| `reversal` of a sale | `-owedOf(-price_cents, -paid_cents)` |
| `reversal` of a repayment | `-paid_cents` |
| everything else | `0` |

A reversal holds a *negated snapshot* of its source, so a reversed sale of price
P paid p stores `price_cents = -P`, `paid_cents = -p`. Passing that to
`owedCents` gives `max(0, -P + p)` — **zero**, not the `-(P - p)` needed to
cancel the source row. The column would keep the reversed sale's debt while the
Credit tab correctly showed none. `loanCents` in `derive.js` implements this,
beside `incomeCents` and `expenseCents` so the sheet and the screens cannot
drift; `test/exportRows.test.js` pins it, and the reconciliation test fails if it
is ever "simplified" back.

Two notes on the choices. The partial-payment row reproduces exactly what the
archive already did — a credit row dated 2025-09-05 carried Income 75 and Loan 15
(ADR 002 D1) — so the export stays continuous with the old file. And the
negative Loan on repayments is what keeps the column totals meaningful:

- `Σ Income` = all cash received
- `Σ Loan` = net outstanding debt
- `Σ Expense` = all cash paid out
- profit = `Σ Income − Σ Expense`

The archive's misspelling `Purcase` is preserved deliberately, for continuity
with 397 existing rows.

### 4.2 Rules

- Soft-deleted rows are excluded entirely.
- Amounts are written as Rand (`cents / 100`) rounded to 2 decimals, never as
  cents, since a human reads this file.
- A cell with no amount is left **blank, not zero** — the archive omits empty
  cells entirely.
- Dates are **text in local time**, `2026-07-26 14:03:11`, which is the shape the
  archive stores. Not only continuity: a real Excel date cell is a serial, and
  SheetJS converts a JS `Date` into one through a UTC/local step that shifts it
  by the offset — a quiet corruption in a ledger that stores UTC and buckets in
  local time.
- Months are worksheets named `july 2026` — full lowercase month **and year**.
- Export reads local data, which is now the only data (ADR 005 D1), so the
  staleness warning from ADR 003 D5 is not needed.

> *Two corrections made in Phase 5, after reading the archive rather than the
> notes about it.*
>
> **The header is `Expence` in the archive**, not `Expense` as stated above and
> in ADR 001 D5 / ADR 003 D5. The export writes the corrected spelling: a column
> heading is structure, and the one thing in the file a reader is entitled to see
> spelled right. `Purcase` is *not* corrected — that is a value written into 397
> existing rows, and history is copied as it was.
>
> **Sheet naming originally said** to reuse the archive's own names (`May`,
> `July`, `sept`…) for months present in the data. That rule can never fire:
> ADR 003 D7 means no archive data is ever imported, so every month exported is
> one this app recorded itself. Only the fallback applies, and it needed a year —
> the archive's names carry none, so a second July would collide, and Excel
> requires sheet names to be unique.

---

## 5. Build phases

Each phase ends in something demonstrable. Phases 1–3 run against the in-memory
repository, so screens are on a phone from Phase 2 onward.

### Phase 1 — Foundation *(size: M)*

1. Vite + React 18 + Tailwind scaffold (ADR 003 D1); light/dark from
   `prefers-color-scheme`, light-first, high contrast (ADR 002 D9).
2. **Money module** — the single cents↔Rand boundary required by ADR 003 D4:
   `toCents`, `toRand`, `formatRand`. Nothing else in the codebase divides by
   100.
3. **Repository interface** — one module, the only thing that ever touches
   storage (ADR 005 D6). Methods: `listTransactions({month, customerId})`,
   `getTransaction`, `addTransaction`, `updateTransaction`,
   `deleteTransaction`, `reverseTransaction`, `listMonths`, `listCustomers`,
   `findOrCreateCustomer`, `customerBalances`, `totalOwedCents`,
   `monthSummary`, `getSettings`, `saveSettings`.
   **Every method is async**, including in the in-memory implementation.
   IndexedDB cannot answer synchronously, so awaiting from the start is what
   makes the Phase 4 swap invisible to components.
4. **In-memory implementation** of that interface.
5. **Seed script** — a few weeks of plausible activity: sales weighted to R15,
   partial payments, several debtors, a couple of expenses, one repayment.
   Enough volume that Ledger and Credit are judged realistically, not against
   three rows.

**Done when:** `npm run dev -- --host` serves a themed shell, and the seeded
repository can be queried from the console.

### Phase 2 — Home and the sale flow *(size: L)*

Implements ADR 006 in full, plus the 82% path.

1. Four-tab shell — **Home · Ledger · Credit · Summary** (ADR 006 D1).
2. Home: "Add transaction" cards, then This month, then Owed to you
   (ADR 006 D2).
3. Sale sheet: four presets from settings + "Other amount" (ADR 006 D3,
   ADR 004 D3).
4. Keypad, replacing the sale sheet in place. No quantity stepper (ADR 004 D4).
5. Confirm sheet (ADR 002 D4): price shown, **Paid** editable and pre-filled to
   the full price, live `owed` / `change to give`.
6. Customer requirement — Save disabled while `owed > 0` and no customer is
   chosen (ADR 002 D5), with inline create via `findOrCreateCustomer`.

**Done when:** a routine sale is Sale → R15 → Save; a partial payment demands a
customer; an overpayment shows change and does not create credit.

### Phase 3 — Ledger and Credit *(size: L)*

1. Ledger: month chips, day grouping, one row per transaction, partial sales
   shown as one entry with price/paid/owed (ADR 001 D5, ADR 002 D1).
2. Entry actions: **Edit · Reverse · Delete**, unconditional on ordinary rows
   (ADR 005 D4). No sync state anywhere.
3. Within a reversal pair the actions are restricted (ADR 007): a reversed row
   offers none of the three, and a reversal offers only Delete, labelled **Undo
   reversal**. The reason must be visible on the row — an action that is simply
   missing reads as a bug.
4. Reversal entries visually paired with what they reverse (ADR 004 D2's
   surviving consequence).
5. Credit: customers with derived balances, largest first.
6. Repayment sheet with FIFO application (ADR 002 D6).
7. Empty states for all four tabs — the database starts empty (ADR 003 D7).

**Done when:** editing a sale's paid amount immediately moves the customer's
balance on the Credit tab, with no refresh and nothing cached.

### Phase 4 — Persistence *(size: M)*

1. Dexie schema per §3; swap the in-memory repository for the Dexie one. **No
   screen changes** — if any are needed, the boundary in Phase 1 was wrong.
   Declare `customers.name_key` as a **unique** index (§3.2), turning ADR 001
   D3's guarantee from a convention into a constraint.
2. Soft delete throughout; every read filters `deleted_at`.
3. `navigator.storage.persist()` requested on first launch. This matters more
   here than in most apps: the phone is the only copy (ADR 005 D1), and without
   the persistent-storage grant a browser may evict IndexedDB under storage
   pressure.
4. Verify data survives refresh, app close, and phone restart.

**Done when:** the seed script is switched off and hand-entered data survives a
phone restart.

### Phase 5 — Summary and export *(size: M)*

ADR 005 D3 promotes export from a convenience to the backup mechanism, so it
ships here rather than last.

1. Summary tab: month figures, sales count, active days, credit given,
   repayments received.
2. SheetJS export per §4, downloaded on device.
3. `last_exported_at` + `entries_since_export` tracked; dismissible nudge banner
   when the export is stale.

> **Gate: do not record real shop transactions until this phase ships.** Before
> it, the app holds data that cannot leave the phone, which is precisely the
> risk ADR 001 D2 identified and ADR 005 D1 accepted only because export
> mitigates it.

**Done when:** a generated `.xlsx` opens with the archive's column layout, and
its Income/Loan totals reconcile against the Credit tab.

### Phase 6 — PWA, settings, deploy *(size: S)*

1. Manifest + icons; service worker caching the app shell (ADR 001 D1).
2. Settings screen: edit the four preset values (ADR 004 D3).
3. Deploy static build to Vercel (ADR 003 D6, ADR 005 D2) — HTTPS is required
   for the service worker, and this is the only thing the network is used for.
4. Install to home screen; confirm it launches and functions in airplane mode.

**Done when:** the app runs from the home screen with no network, and a preset
changed in settings persists across a restart.

---

## 6. Traceability — every in-force decision

Confirms this plan implements the current ADR set. Superseded decisions are in
§1 and deliberately absent here.

| ADR | Decision | Where implemented | Phase |
|---|---|---|---|
| 001 D1 | Installable PWA | Manifest + service worker | 6 |
| 001 D3 | Customers as records, not free text | `customers.name_key` unique (§3.2) | 1, 2 |
| 001 D5 | One ledger, filtered by month | `occurred_at` + month chips | 3 |
| 001 D6 | Single user, `recorded_by` retained | `transactions.recorded_by` (§3.1) | 1 |
| 002 D1 | Sales are (price, paid) pairs | Per-kind semantics (§3.1); confirm sheet | 2 |
| 002 D3 | Presets are amounts, not products | No product table anywhere | 2 |
| 002 D4 | Confirm dialog on every entry | Confirm sheet | 2 |
| 002 D5 | Customer required for unpaid balance | Save disabled while `owed > 0` | 2 |
| 002 D6 | Repayments apply FIFO to total balance | Derived allocation (§3.4) | 3 |
| 002 D8 | Dashboard content | Home: month figures + owed | 2 |
| 002 D9 | Theme follows system | `prefers-color-scheme`, light-first | 1 |
| 003 D1 | React 18 + Vite + Tailwind | Scaffold | 1 |
| 003 D4 | Money as integer cents | Money module; all `_cents` fields | 1 |
| 003 D5 | Client-side SheetJS export | Export module (§4) | 5 |
| 003 D6 | Vercel hosting | Static deploy | 6 |
| 003 D7 | Clean slate, no migration | Seed data is dev-only; ships empty | 1, 3 |
| 004 D3 | Presets R15/30/45/60, editable | `settings.preset_cents`; settings screen | 2, 6 |
| 004 D4 | Keypad, no quantity stepper | Keypad only | 2 |
| 005 D1 | Phone is system of record | Dexie only; no network at runtime | 4 |
| 005 D2 | Static PWA on Vercel | Build output only | 6 |
| 005 D3 | Export is the backup | Phase 5 gate + nudge banner | 5 |
| 005 D4 | Free edit/delete + optional reversal | Entry actions, unrestricted outside a reversal pair | 3 |
| 007 D1 | Reversal pairs are frozen | `assertEditable` / `assertDeletable` / `assertReversible` | 1 ✅ |
| 007 D2 | Deleting a reversal undoes it | Deletion allowed on reversals only | 1 ✅ |
| 008 D1 | Sale carries a customer only while it owes | `saleCustomer`, shared by create and edit | 1 ✅ |
| 008 D2 | Seed uses no real debtor's name | `seed.js` names + collision test | 1 ✅ |
| 005 D5 | No auth (PIN optional) | Nothing to implement (§2.2) | — |
| 005 D6 | Six Supabase-forward practices | §3 preamble; audited below | 1, 4 |
| 006 D1 | Home screen, app-named header | Home tab | 2 |
| 006 D2 | Inline actions, summary below | Home layout | 2 |
| 006 D3 | Presets inside the sale sheet | Sale sheet → keypad | 2 |

### ADR 005 D6 practices — where each is honoured

| Practice | Implementation |
|---|---|
| Client-generated UUID keys | `crypto.randomUUID()` on every insert |
| `created_at` / `updated_at` in UTC | On all three tables |
| Integer cents | Every money field is `_cents`; one conversion module |
| `recorded_by` retained | `transactions.recorded_by` |
| One repository module | Phase 1 item 3; Phase 4 swaps it with zero screen edits |
| Soft delete | `deleted_at` on all tables; reads filter it |

---

## 7. Risks

| Risk | Mitigation |
|---|---|
| Phone lost, wiped, or replaced | Export to `.xlsx` and share off-device (Phase 5 gate). Accepted risk under ADR 005 D1. |
| Browser evicts IndexedDB | `navigator.storage.persist()` (Phase 4); verify the grant was actually given, don't assume. |
| Backup is not restorable | Known and accepted (§2.3). The `.xlsx` is readable by a human and by the future importer. |
| Repository boundary leaks into components | Phase 4 is the test: any screen edit needed during the Dexie swap means the boundary failed. Fix the boundary, not the screen. |
| Extra tap per sale (ADR 006 D2) | Accepted knowingly. Reversible in an afternoon — presets return to Home without touching the data layer. |
| Editing entries corrupts balances | Balances are always derived (§3.4), never stored. |

---

## 8. Sequence summary

```
Phase 1  Foundation ......... scaffold · money · repository · in-memory · seed
Phase 2  Home + sale flow ... ADR 006 layout · presets · keypad · confirm
Phase 3  Ledger + Credit .... month view · edit/reverse/delete · FIFO balances
Phase 4  Persistence ........ Dexie swap · soft delete · storage.persist()
                              ─── real data becomes possible ───
Phase 5  Summary + export ... figures · .xlsx · backup nudge
                              ─── GATE: real shop use starts here ───
Phase 6  PWA + deploy ....... manifest · service worker · settings · Vercel
```

# ADR 001 — Mobile Transaction Keeper: Architecture Decisions

**Date:** 2026-07-25
**Status:** Accepted
**Owner:** Kwamza

## Context

The existing app (`Budget.py`) is a Python terminal program that reads and writes
`transactions.xlsx` via openpyxl. It records shop income, expenses, and customer
credit in Rand, with one worksheet per month (`May`, `July`, `Aug`, `sept`, `oct`,
`Nov`, `march`) and columns `Date | Description | Expense | Income | Loan`. Data
spans May 2025 to March 2026, roughly 400 rows.

It can only run on the machine holding the Excel file. The goal is to record
transactions from a phone, at the point of sale, with the ledger updating
immediately and remaining exportable as a spreadsheet.

---

## Decision 1 — Delivery: installable web app (PWA)

**Chosen:** Mobile-first web app, installed via "Add to Home Screen".

**Alternatives considered:**

- *Native app (React Native / Flutter, Play Store)* — better hardware access,
  but requires a developer account, store review on every release, and a build
  pipeline. Disproportionate for a single-user shop ledger.
- *Google Form feeding a Sheet* — near-zero effort, but no credit tracking, no
  running balance, no summary screen. Doesn't replace the existing app.

**Rationale:** A PWA runs on any phone, updates instantly without a store
release, and — via a service worker and IndexedDB — satisfies the offline
requirement (Decision 4) as well as a native app would for this workload. Also
opens on desktop, so the current machine keeps working.

---

## Decision 2 — Data store: Supabase (Postgres) with a local phone copy

**Chosen:** Supabase free tier as the system of record; IndexedDB on the phone
as the write-ahead cache; Excel export generated on demand.

**Alternatives considered:**

- *Google Sheets as the database* — the spreadsheet stays the storage layer.
  Rejected: API writes take 1–3s, quotas apply, and reconciling queued offline
  rows against a sheet whose row positions may have shifted is unreliable.
  Also keeps credit as text-matched, the existing defect (see Decision 3).
- *Phone-only IndexedDB, no server* — simplest, fully offline, no accounts, no
  hosting. Rejected: no backup and single-device only. Losing or wiping the
  phone destroys the ledger, including outstanding debts.
- *Sync the existing `transactions.xlsx` via OneDrive/Dropbox* — preserves the
  current file exactly. Rejected: concurrent-edit conflicts, and a poor editing
  target from a phone.

**Rationale:** The offline requirement means a local-first client regardless of
backend, so the real question is whether a server exists at all. Supabase is the
cheapest way to have one and provides the property that matters most for
financial records: a backup that is not the phone. Free tier comfortably covers
the expected volume (hundreds of rows per month).

**Consequences:**

- Requires a free Supabase account and project.
- Row Level Security must be enabled even for a single user, since the anon key
  is shipped to the browser.
- The `.xlsx` deliverable is now a generated artifact, not the source of truth.

---

## Decision 3 — Credit tracked as customer records, not free-text names

**Chosen:** A `customers` table. Credit transactions reference a customer by ID;
outstanding balance is derived from transactions, not stored as a mutable cell.

**Alternative considered:** Keep typing the customer name each time, as
`Budget.py` does (matching on `name + " credit"`).

**Rationale:** The existing data already demonstrates the failure mode —
one customer's name, typed with a capital in May and lower case in November,
produced two separate debtor rows
because the match is case-sensitive string equality. A typo silently creates a
phantom customer and hides money owed. On a phone keyboard, typo rates go up,
not down.

**Consequences:**

- Migration must merge case- and whitespace-variant customer names, with review
  before committing.
- Recording credit becomes: pick from a list (or add new), rather than free text.

---

## Decision 4 — Offline-capable: entries queue locally and sync

**Chosen:** Writes commit to IndexedDB immediately and sync to Supabase in the
background when connectivity returns. The UI never blocks on the network.

**Alternative considered:** Online-only. Rejected — signal at the shop is not
guaranteed, and a sale cannot wait for a network round trip.

**Rationale:** Recording a sale must succeed in under a second, every time,
regardless of signal. Conflict risk is low: a single user appending
immutable transaction rows, so last-write-wins on an append-only log is
sufficient. No merge strategy required.

**Consequences:**

- Each transaction needs a client-generated UUID so retried syncs are idempotent.
- The UI must show sync state (pending / synced) so it is clear what has reached
  the server.

---

## Decision 5 — One continuous ledger, filtered by month

**Chosen:** A single `transactions` table with a timestamp. The app filters by
month for display and summaries. Excel export still writes one worksheet per
month to match the current file layout.

**Alternative considered:** Keep physically separate monthly sheets.

**Rationale:** `Budget.py` prompts "Enter the name of the sheet you want to
access" before every single transaction. On a phone that is unacceptable
friction on the most frequent action. Month is derivable from the date; it does
not need to be a storage decision. The sheet-per-month view is preserved where
it actually matters — the export.

---

## Decision 6 — Single user

**Chosen:** One account. Simple auth (Supabase email login or a PIN gate).

**Rationale:** Only Kwamza records transactions today. Schema will nonetheless
carry a `recorded_by` column so staff accounts can be added later without a
migration of existing rows.

---

## Resulting architecture

```
Phone (PWA)
  ├── UI: record sale / expense / credit, view summary, view recent
  ├── IndexedDB: local copy + pending-sync queue
  └── Service worker: offline shell
        │
        │  (sync when online)
        ▼
Supabase (Postgres)
  ├── transactions (id uuid, occurred_at, type, description,
  │                 amount, customer_id, recorded_by, synced_at)
  └── customers (id, name, created_at)
        │
        ▼
Excel export → transactions.xlsx (sheet per month,
               columns Date | Description | Expense | Income | Loan)
```

## Open items

- Hosting target for the PWA (Vercel / Netlify free tier) — not yet decided.
- Whether historical Excel data is migrated in full or archived as-is.
- Fixed expense/income categories vs. free-text descriptions.

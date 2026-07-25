# ADR 003 — Mobile Transaction Keeper: Technical Decisions

**Date:** 2026-07-25
**Status:** Accepted
**Owner:** Kwamza
**Follows:** [ADR 001 — Architecture](001-mobile-app-architecture.md),
[ADR 002 — Design](002-design-decisions.md)

---

## Decision 1 — React + Vite + Tailwind CSS

**Chosen:** React 18 with Vite as the build tool and Tailwind for styling.

**Alternatives considered:**

- *Svelte + SvelteKit* — roughly 40% less code for an app this size and reads
  closer to plain HTML/JS. Rejected on ecosystem size.
- *Plain HTML/CSS/JS, no build step* — a single readable file, no toolchain.
  Rejected: four tabs, an offline queue, and a customer list sit just past the
  point where no-framework stops being simpler.

**Rationale:** The owner will read and modify this code personally, coming from
beginner-level Python. React's advantage here is not elegance — Svelte wins on
that — but that every question that will come up has already been answered
publicly, and tooling and AI assistance are strongest for it.

**Consequences:** Node/npm toolchain required for development. More boilerplate
than the alternatives.

---

## Decision 2 — Auth: email + password, persistent session

**Chosen:** Supabase email/password auth. Logged in once at install; the session
refresh token persists, so re-authentication is effectively never seen.

**Alternatives considered:**

- *Magic link* — no password to remember, but every login requires email access
  and connectivity, which fails precisely in the low-signal case the app is
  designed for.
- *Local PIN, no account* — fastest and fully offline, but the Supabase anon key
  ships in the client, so a PIN gates only the UI, not the data.

**Rationale:** Since ADR 001 places a server behind the app, client-side-only
protection is insufficient. Password entered once is the least intrusive option
that is actually secure.

**Consequences:** Row Level Security policies must scope all rows to the
authenticated user, even though there is only one.

---

## Decision 3 — Offline sync: hand-rolled outbox queue

**Chosen:** Dexie over IndexedDB. Writes commit locally with a client-generated
UUID and enter a pending queue; a background drainer pushes to Supabase when
online and marks rows synced.

**Alternative considered:** a sync engine (PowerSync, ElectricSQL).

**Rationale:** A single user appending rows that are immutable once written has
no conflicts to resolve — last-write-wins on an append-only log is correct by
construction. A sync engine would add a dependency and free-tier limits to guard
against a scenario that cannot occur. Estimated ~150 lines, fully owned.

**Consequences:**

- Client-generated UUIDs make retried pushes idempotent.
- The UI must surface sync state (pending vs. synced) per entry.
- Repayments (ADR 002 Decision 6) mutate derived balance, so they are stored as
  their own append-only rows rather than edits to prior sales — preserving the
  append-only property the correctness argument depends on.

---

## Decision 4 — Money stored as integer cents

**Chosen:** All amounts persisted as integers in cents (R15.00 → `1500`).
Formatting to Rand happens only at display.

**Rationale:** Floating-point sums drift; a ledger that fails to balance is
worse than useless. Partial payments (ADR 002 Decision 1) will produce non-round
amounts, so this cannot be dismissed as theoretical even though historical data
is whole-Rand.

**Consequences:** Every read and write crosses a conversion boundary; centralise
it in one helper rather than scattering `/100`.

---

## Decision 5 — Excel export generated client-side (SheetJS)

**Chosen:** The phone builds the `.xlsx` from its local data using SheetJS and
downloads it directly.

**Alternative considered:** a server-side or Edge Function export job.

**Rationale:** The data is already on the device, so no round trip is needed and
export works offline. Avoids running and paying for server-side compute.

**Consequences:** Export reflects local state, which may lag the server if sync
is pending — the UI should say so when the outbox is non-empty. Output preserves
the original layout: one worksheet per month, columns
`Date | Description | Expense | Income | Loan`.

---

## Decision 6 — Hosting on Vercel

**Chosen:** Vercel free tier, deployed from the repository.

**Rationale:** Free at this scale, HTTPS by default (required for a PWA service
worker), and trivially swapped for Netlify or Cloudflare Pages if needed. Low
stakes and reversible.

---

## Decision 7 — Clean slate; existing data archived

**Chosen:** No data is migrated. `transactions.xlsx` is retained as an archive
and the new database starts empty.

**Alternatives considered:**

- *Full migration with a duplicate-customer merge review* — was the standing
  recommendation, since 14 months of history makes the dashboard useful
  immediately and forces the case-variant duplicate customers to be merged
  once, cleanly.
- *Seed only the open customer balances* — offered as a middle path; also
  declined.

**Rationale:** Owner's decision, made with the outstanding balances known.

**Consequences — accepted knowingly:**

- **The outstanding customer balances do not carry over.** They are written off;
  the app starts from zero and does not track them. *(Revised 2026-07-25: this
  section previously itemised who owed what. Those figures were removed at the
  owner's request — the slate is clean and there is nothing to carry.)*
- Dashboard figures (ADR 002 Decision 8) will be empty until new entries
  accumulate.
- The preset amounts in ADR 002 Decision 3 are unaffected — they were derived
  from the archived data before this decision and are hardcoded from it.
- Known defects in the archive are not inherited: the March 2026 row recording a
  R400 purchase in the Expense column, and the case-variant duplicate customers.

---

## Resulting technical stack

```
Client (PWA)
  React 18 + Vite + Tailwind
  Dexie / IndexedDB        — local store + outbox queue
  SheetJS                  — .xlsx export on device
  Service worker           — offline app shell
        │  HTTPS, JWT
        ▼
Supabase
  Postgres + Row Level Security
  Email/password auth
        │
  Tables: transactions (id uuid PK, occurred_at, kind,
                        description, price_cents, paid_cents,
                        customer_id nullable, recorded_by, synced_at)
          customers    (id uuid PK, name, created_at)
          repayments   (id uuid PK, customer_id, amount_cents, occurred_at)

Hosting: Vercel
```

## Open items

- Preset amounts are fixed at R10 / R15 / R20 / R30 (from archived data);
  whether they later auto-derive from live data is deferred.
- Where expense entry lives in the UI (ADR 002 open items).
- Whether the Ledger permits editing past entries, or corrections only — note
  that free editing would weaken the append-only assumption in Decision 3.

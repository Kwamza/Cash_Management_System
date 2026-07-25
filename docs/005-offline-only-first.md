# ADR 005 — Offline-only first; Supabase deferred

**Date:** 2026-07-25
**Status:** Accepted
**Owner:** Kwamz
**Supersedes:** [ADR 001](001-mobile-app-architecture.md) Decision 2 (partially)
and Decision 6, [ADR 003](003-technical-decisions.md) Decision 2

## Context

ADR 001 placed a Supabase Postgres behind the app as the system of record, with
IndexedDB as a write-ahead cache and a background sync queue. That decision was
made on the assumption that a server was needed.

On review, the actual requirement is narrower: the app must work at the counter,
on one phone, with no signal. Nothing in day-to-day use requires a server. The
server was there for backup, not for function.

---

## Decision 1 — The phone is the system of record; no backend

**Chosen:** Dexie/IndexedDB on the device is the only store. No Supabase, no
auth, no network calls at runtime. The app is fully functional the moment it is
installed and never degrades with signal.

**Rationale:** ADR 001 Decision 2 rejected the phone-only option on one ground
and one ground only — *"no backup and single-device only."* That is a real
concern, but it is addressable without a server (Decision 3 below), and it was
being paid for with auth, Row Level Security, JWT refresh, an outbox drainer,
and a permanent split between local and remote truth. For a single user
recording 5–16 small sales a day, that is a large amount of machinery bought for
one property.

**Consequences:**

- Every part of ADR 001 Decision 4 (offline queue) collapses into "write to
  Dexie." There is nothing to sync, no pending state, and no idempotency
  requirement, because there is no second copy.
- **ADR 003 Decision 3's outbox queue is not built.** Its correctness argument —
  append-only, last-write-wins, client-generated UUIDs — is now unnecessary for
  sync purposes. Append-only is retained anyway, for the audit-trail reason in
  ADR 004 Decision 2.
- **ADR 004 Decision 2 changes shape.** "Deletable while pending, immutable once
  synced" has no `synced` boundary any more. See Decision 4 below.
- The `recorded_by` column from ADR 001 Decision 6 is retained in the schema, so
  the multi-user door stays open at zero cost.

---

## Decision 2 — Still a hosted PWA, still on Vercel

**Chosen:** ADR 003 Decision 6 stands. The static app is deployed to Vercel and
installed from there via "Add to Home Screen." It makes no network requests
after install.

**Rationale:** "Offline-only" describes the *data*, not the delivery. A service
worker requires an HTTPS origin to register, so the app still needs to be served
from somewhere once in order to be installed and updated. Vercel remains free
and appropriate; the difference is that it now serves static files exclusively
and holds no data.

**Consequences:**

- Shipping an update means deploying and letting the service worker pick it up —
  the phone must be online at that moment, and only that moment.
- Nothing about the app's runtime depends on Vercel being reachable.

---

## Decision 3 — Excel export is now the backup mechanism

**Chosen:** The SheetJS export from ADR 003 Decision 5 is promoted from a
convenience feature to the app's answer to durability. The app prompts for an
export when one has not been taken recently.

**Rationale:** This is the mitigation that makes Decision 1 defensible. Decision 1
knowingly accepts the risk ADR 001 rejected — a lost, wiped, or replaced phone
destroys the ledger, including outstanding debts. A `.xlsx` written to the phone's
storage and shared to email, WhatsApp, or cloud storage is a real off-device
backup, produced by a feature that was being built regardless, and it lands in
the same format as the existing archive.

**Consequences:**

- Export moves earlier in the build order than it otherwise would; it is not a
  finishing touch.
- Export must be reachable in one or two taps, not buried.
- A "last exported" timestamp is stored and surfaced. The nudge should be gentle
  and dismissible, not a blocking modal.
- **Restore is out of scope.** The export is a backup in the sense that the data
  survives; recovering it into a fresh install would be manual. An importer is a
  candidate for later, and is also the natural bridge if Supabase is ever added
  (Decision 6).

---

## Decision 4 — Free delete and edit, with a reversal option retained

**Chosen:** Any entry can be deleted or corrected outright. Reversal entries
remain available for the case where the owner wants a correction to be visible
rather than silent.

**This supersedes ADR 004 Decision 2**, which drew the immutability line at the
moment a row synced to the server.

**Rationale:** That line no longer exists — no row ever leaves the device, so
"once it has left the device" is never true and the rule would degenerate into
"everything is always deletable." Rather than pick an arbitrary replacement
boundary such as a time window, the simpler and more honest position is that the
owner of a single-user personal ledger may edit their own ledger. The audit trail
that append-only was protecting matters when multiple people write to shared
data, which is precisely the scenario ADR 001 Decision 6 confirms does not exist.

**Consequences:**

- The pending/synced distinction disappears from the Ledger UI entirely, along
  with the sync-state indicators required by ADR 001 Decision 4 and ADR 003
  Decision 3.
- The delete-vs-sync race condition noted in ADR 004 Decision 2 cannot occur.
- Deriving customer balances from transactions (ADR 001 Decision 3) still holds
  and now matters more: editing a sale must recompute the affected customer's
  balance, so balances must never be cached as stored values.
- **If Supabase is added later, this is the decision that has to be revisited
  first** — see Decision 6.

---

## Decision 5 — No auth; optional PIN gate

**Chosen:** No account, no login. A local PIN or device-biometric gate on app
open is available if wanted, as a UI-level lock.

**This supersedes ADR 003 Decision 2.**

**Rationale:** ADR 003 Decision 2 rejected a local PIN on the grounds that *"the
Supabase anon key ships in the client, so a PIN gates only the UI, not the
data."* With no Supabase there is no anon key and no remotely reachable data —
the data is local, and is already protected by the phone's own lock screen. A PIN
now gates exactly what it claims to, which makes it proportionate rather than
misleading.

**Consequences:**

- Row Level Security, JWT handling, and session persistence all disappear.
- Whether the PIN gate ships at all is deferred; the app is usable without it.

---

## Decision 6 — Recorded path for adding Supabase later

Not planned. Recorded so the option stays open and the local build does not
accidentally foreclose it.

**What the local-first build should do now, at near-zero cost, to keep the door
open:**

| Practice | Why it matters later |
|---|---|
| Client-generated UUID primary keys on every row | Rows can be pushed to Postgres as-is; no ID remapping, and re-pushing a row is idempotent |
| Every row carries `created_at` and `updated_at` (UTC) | These become the basis of any later change-detection or delta sync |
| Integer cents everywhere (ADR 003 Decision 4) | Maps directly to Postgres `bigint`; no float reconciliation on migration |
| `recorded_by` retained (ADR 001 Decision 6) | Rows can be attributed to a user account without a backfill |
| All data access behind one repository module, not Dexie calls scattered through components | The sync layer has exactly one place to attach; screens don't change |
| Soft-delete (`deleted_at`) rather than hard delete | A row deleted on one device can be propagated as a deletion; hard-deleted rows are invisible to sync and resurrect |

The last two are the ones worth being disciplined about. The others fall out of
following the existing ADRs.

**What adding Supabase would then involve, in order:**

1. Create the project; port the Dexie schema to Postgres — it is the same shape,
   with `bigint` cents and `uuid` primary keys.
2. Add email/password auth per the superseded ADR 003 Decision 2, and RLS
   policies scoping every row to the authenticated user.
3. Reintroduce **ADR 004 Decision 2 first**, before any sync code: restore the
   pending/synced distinction and the rule that a synced row is corrected by
   reversal rather than edited. Decision 4 above is the one genuine
   incompatibility, and it must be resolved before two copies of the data exist.
4. Build the outbox drainer per ADR 003 Decision 3 — roughly 150 lines, attached
   to the repository module.
5. Backfill: push the existing local rows once. With UUID keys and idempotent
   writes this is a loop, not a migration.

Steps 1–2 are configuration. Step 3 is the design decision. Steps 4–5 are the
code. Estimated at a weekend, provided the six practices above were followed.

---

## Status of superseded decisions

| ADR | Decision | Status under this ADR |
|---|---|---|
| 001 | D2 — Supabase as system of record | Superseded; phone is system of record |
| 001 | D4 — Offline queue and sync | Moot; no second copy to sync to |
| 001 | D6 — Single user, Supabase auth | Auth portion superseded by D5 |
| 003 | D2 — Email/password auth | Superseded; no auth, optional PIN |
| 003 | D3 — Outbox queue | Not built; Dexie retained as sole store |
| 003 | D5 — Client-side Excel export | Reinforced; now the backup mechanism (D3) |
| 003 | D6 — Vercel hosting | Stands; static delivery only (D2) |
| 004 | D2 — Delete pending, reverse synced | Superseded by D4 |

**Unaffected:** all of ADR 002 (the design, screen map, and sale model), ADR 003
Decision 1 (React/Vite/Tailwind) and Decision 4 (integer cents), and ADR 004
Decisions 1, 3, and 4 (unified "+", preset values, keypad).

## Open items

- Whether the PIN gate ships in the first version (D5).
- Whether an `.xlsx` importer is built to make the backup restorable (D3).
- Export cadence for the backup nudge — weekly, or after N unexported entries.

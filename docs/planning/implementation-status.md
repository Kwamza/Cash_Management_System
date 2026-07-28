# Implementation Status

**Tracks:** [implementation-plan.md](implementation-plan.md)
**Last updated:** 2026-07-28 — Phases 1–6 complete; deployed to Vercel and
installed on the phone. Using it there produced two findings — a slow launch and
no way to lock the app — which **ADR 010** answers by shipping an Android package
instead of an installed web app. Measurement first: the web app relaunches in
**65 ms** with every asset cache-served, so the wait is Chrome's WebAPK start,
not this code. Phase 7 is built and the APK compiles; the rest needs the phone.

The Dexie swap required **zero screen changes**, confirming the Phase 1 boundary.
ADRs 007, 008, 009 and 010 accepted and implemented. **215 tests passing**, the
repository contract running against both storage engines.

Status key: `[ ]` not started · `[~]` in progress · `[x]` done · `[!]` blocked ·
`[-]` dropped

---

## Overall

| Phase | Scope | Status |
|---|---|---|
| 0 | Decisions before Phase 1 | `[x]` 1 / 3 decided, 2 deferred |
| 1 | Foundation | `[x]` 5 / 5 |
| 2 | Home and the sale flow | `[x]` 6 / 6 |
| 3 | Ledger and Credit | `[x]` 9 / 9 |
| 4 | Persistence | `[x]` 6 / 6 |
| 5 | Summary and export | `[x]` 7 / 7 |
| 6 | PWA, settings, deploy | `[x]` 5 / 5 — deployed to Vercel 2026-07-28 |
| 7 | Android app, PIN lock | `[~]` built; needs the APK installed on the phone |

**Current phase:** 7 — the APK builds; what remains can only be checked on the
phone (ADR 010).

Data persists, and it can now leave the phone. The Phase 5 **gate lifts** once
the export has been run once on the actual phone. The banner narrows to the
storage-eviction risk when a backup is current, and asks for one when it is not.

**Carried into Phase 6:** the service worker must precache the `xlsx` chunk. An
export that needs the network is not a backup for an offline-only app.

---

## Phase 0 — Decisions before Phase 1

| | Item | Recommendation | Decided |
|---|---|---|---|
| `[x]` | JavaScript or TypeScript | Plain JavaScript | **Plain JavaScript**, 2026-07-25 |
| `[x]` | PIN gate in v1? | No | **Yes, optional and off by default**, 2026-07-28 — ADR 010 D3 |
| `[~]` | `.xlsx` importer in v1? | No | deferred — but see the note below |

---

## Phase 1 — Foundation ✅

| | Task | File | Governing decision |
|---|---|---|---|
| `[x]` | Vite + React 18 + Tailwind scaffold; light/dark from system | `vite.config.js`, `src/index.css` | ADR 003 D1, 002 D9 |
| `[x]` | Money module — `toCents` / `toRand` / `formatRand` / `parseRandInput` | `src/lib/money.js` | ADR 003 D4 |
| `[x]` | Repository interface (the only module touching storage) | `src/data/repository.js` | ADR 005 D6 |
| `[x]` | In-memory repository implementation | `src/data/memoryRepository.js` | — |
| `[x]` | Seed script — 28 days of plausible activity | `src/data/seed.js` | plan §5 Phase 1 |

Supporting modules not itemised in the plan: `src/lib/id.js` (UUIDs),
`src/data/derive.js` (balances, income, FIFO), `src/data/rows.js` (row
construction + invariants). Derivations and invariants live outside the
repository implementations deliberately, so the Phase 4 swap cannot change what
a balance means.

**Exit criteria — met:**

- `npm run dev` serves the themed shell; verified in light and dark.
- Seeded repository queryable as `repo` in the console.
- **71 tests passing** (`npm test`) across money, invariants, reversals,
  ADR 007 freezing, ADR 008 customer/seed rules, soft-delete write guards,
  local-time bucketing, summaries, FIFO balances and repository write paths.
- Verified in-browser: `totalOwed` matches the sum of balances; month summary
  reconciles against a hand sum; a reversal exactly restores the prior balance;
  soft-deleted rows disappear from reads but persist with `includeDeleted`;
  `findOrCreateCustomer` matches an existing customer regardless of case or
  surrounding spaces (ADR 001 D3);
  a sale with an unpaid balance and no customer is rejected (ADR 002 D5).

---

## Phase 2 — Home and the sale flow ✅

| | Task | File | Governing decision |
|---|---|---|---|
| `[x]` | Four-tab shell — Home · Ledger · Credit · Summary | `src/App.jsx` | ADR 006 D1 |
| `[x]` | Home: Add transaction → This month → Owed to you | `src/screens/Home.jsx` | ADR 006 D2, 002 D8 |
| `[x]` | Sale sheet with four presets + Other amount | `src/features/sale/SaleFlow.jsx` | ADR 006 D3, 004 D3 |
| `[x]` | Keypad replacing the sale sheet in place | same file, one `<Sheet>` | ADR 004 D4, 006 D3 |
| `[x]` | Confirm sheet — editable Paid, live owed / change | same file | ADR 002 D4, D1 |
| `[x]` | Customer required while `owed > 0`; inline create | same file | ADR 002 D5, 001 D3 |

Supporting: `src/ui/Sheet.jsx` (bottom sheet), `src/ui/Toast.jsx`,
`src/hooks/useAppData.js` (single load point), `src/screens/Placeholder.jsx`
(Ledger/Credit/Summary until Phases 3 and 5).

**Exit criteria — met, verified by driving the live app:**

- Routine sale is **Sale → R15 → Save**; income rose R15, toast shown, Home
  figures refreshed.
- Partial payment (R15 item, R9 paid — ADR 002 D1's worked example) shows
  `Owed R6`, asks "Who owes the R6? (required)", and **Save stays disabled
  until a customer is named**. Owed rose R6; toast named the customer.
- Overpayment (R20 for R15) shows **Change to give R5**, asks for no customer,
  and creates no credit.
- Presets read from `settings.preset_cents`, not hardcoded.
- Keypad replaces the amount step **in place** — one sheet in the DOM
  throughout, per ADR 006 D3.
- All four tabs switch with correct headers; "Owed to you" navigates to Credit.
- Light and dark both resolve correctly.
- 63 tests passing; production build clean.

### Defects found and fixed during Phase 2

| Defect | Fix |
|---|---|
| **Overpayment inflated income.** R20 handed over for a R15 item stored `paid_cents: 2000`, so income rose R20 rather than the R15 actually kept — and would have disagreed with the export, which writes the price (plan §4.1), breaking Phase 5's reconciliation criterion. ADR 002 D1 says overpayment is "not modelled". | `normaliseSale` clamps paid to price on both create and edit paths. The confirm sheet still shows "Change to give" — that is a prompt for the counter, not a stored fact. |
| **Keypad cross-animated with the amount sheet.** Two `<Sheet>` elements briefly co-existed, contradicting ADR 006 D3's "replaces that sheet in place". | Reduced to a single `<Sheet>` whose contents swap by step. |
| **Sale flow could reopen on a stale step.** Reset ran from an effect on `active`; a close and reopen batched into one render leaves the prop unchanged, so the effect never fires. | The flow is remounted with a fresh `key` on every open — structural rather than effect-driven. Covered by a regression test that cancels and reopens in the same tick. |

---

## Phase 3 — Ledger and Credit ✅

| | Task | File | Governing decision |
|---|---|---|---|
| `[x]` | Ledger: month chips, day grouping, entry rows | `src/screens/Ledger.jsx` | ADR 001 D5 |
| `[x]` | Partial sale shown as one entry with price/paid/owed | same | ADR 002 D1 |
| `[x]` | Entry actions Edit · Reverse · Delete on ordinary rows | same + `features/ledger/EditSheet.jsx` | ADR 005 D4 |
| `[x]` | Reversal pair restrictions, with the reason shown | same | ADR 007 D1, D2 |
| `[x]` | Reversals visually paired with their source | same | ADR 004 D2 (surviving consequence) |
| `[x]` | Credit tab — derived balances, largest first | `src/screens/Credit.jsx` | ADR 001 D3, plan §3.4 |
| `[x]` | Repayment sheet with FIFO application | `features/repayment/RepaymentSheet.jsx` | ADR 002 D6 |
| `[x]` | Expense entry (was stubbed in Phase 2) | `features/expense/ExpenseSheet.jsx` | ADR 006 D2 |
| `[x]` | Empty states for all four tabs | across screens | ADR 003 D7 |

Supporting: `src/hooks/useMonthTransactions.js` (per-month slice, keyed to
`useAppData`'s `version` so a write on one screen refreshes another),
`src/lib/dates.js` (local-time display formatting).

**Exit criteria — met, verified by driving the live app:**

- **Editing a sale's paid amount moved the Credit balance immediately.** Naledi's
  partial sale edited R9 → R12; her balance went R6 → R3 and the total R127 →
  R124, with nothing cached.
- Ledger groups by local day, filters by month chip, and shows a partial sale as
  **one row**: "Price R15 · paid R9 · Naledi owes R6".
- Ordinary rows offer Edit · Reverse · Delete. A **reversed** row offers none,
  is struck through, badged, and explains why. A **reversal** offers only
  "Undo reversal" (ADR 007 D2) — verified that undoing it restored the source
  and its three actions.
- Repayment applied oldest-debt-first: Sipho R52 → R42 on a R10 payment, and
  "owing since" moved 2 Jul → 7 Jul as the oldest debts cleared.
- Expense entry adds to the month's expenses and Home's figures.
- First-run path works with **no customers yet**: Save stays blocked on a
  partial sale until a name is typed, which creates the customer inline.
- Empty states verified on all four tabs via `?empty`.
- Light and dark both resolve; no console errors. 79 tests passing; build clean.

### Corrections made during Phase 3

| Issue | Fix |
|---|---|
| **Reversal pairing text was positionally wrong.** It read "Cancels the entry above it", but reversals carry the time they were written, so they sort to the top of a newest-first list and sit *above* their source — often not adjacent at all. | The reversal now names its source and date ("Cancels \\"Sale\\" from 25 Jul"); the frozen-row text no longer refers to position either. |
| `RepaymentSheet` divided by 100 directly, bypassing the single conversion boundary ADR 003 D4 exists to enforce. | Uses `toRand`. |
| Ledger recomputed `reversedIds` and searched the row list per entry — two whole-list scans per row, on months well over a hundred entries. | Both hoisted to once per render. |

**Dev affordance added:** `?empty` loads the first-run empty state in dev
(`src/main.jsx`). The app ships empty under ADR 003 D7, so that state is what a
real user sees on day one and needs to be viewable.

### Phase 3 review — findings, all fixed

Reviewed against ADRs 001–008. All reproduced by execution before being fixed.

| | Finding | Resolution |
|---|---|---|
| `[x]` | **Repayment overpayment inflated income and broke the export.** R20 against a R6 debt recorded income R29 instead of R15, and drove the export's Loan column to −R14 — the spreadsheet would have read as the shop owing the customer. | `normaliseRepayment` caps a repayment at the outstanding balance. Applied in the repository, since the cap needs the derived balance. Both sheets now show "Change to give". |
| `[x]` | Ledger header named the current month, not the month being viewed | Selected month lifted to `App`; the header follows it |
| `[x]` | `rand * 100` in `SaleFlow` converted Rand to cents outside the money module (ADR 003 D4) | Uses `toCents` |
| `[x]` | Edit sheet clamped an overpayment silently, while the sale sheet explains it | Shows "Change to give", matching the sale sheet |
| `[x]` | `useMonthTransactions` had no `.catch()` — a failed read left the screen on "Loading…" forever | Returns `{rows, error}`; the Ledger surfaces the failure |
| `[x]` | Deleting a month's last entry made its chip vanish while still selected | Current and viewed months always get a chip |

The first finding is the same defect class as the Phase 2 sale overpayment,
in the path Phase 3 added — worth noting that fixing a rule for one transaction
kind did not fix it for the others.

---

## Phase 4 — Persistence ✅

| | Task | File | Governing decision |
|---|---|---|---|
| `[x]` | Dexie schema per plan §3 | `src/data/db.js` | ADR 003 D3, 005 D1 |
| `[x]` | `customers.name_key` as a **unique index** | same | ADR 001 D3 |
| `[x]` | Swap in-memory → Dexie **with zero screen edits** | `src/data/dexieRepository.js`, `src/main.jsx` | ADR 005 D6 |
| `[x]` | Soft delete; all reads filter `deleted_at` | same | ADR 005 D6 |
| `[x]` | `navigator.storage.persist()` + verify the grant | `src/hooks/usePersistentStorage.js` | plan §7 |
| `[x]` | Surface the storage and pre-export warnings | `src/ui/Notice.jsx`, `src/App.jsx` | ADR 005 D1, D3 |

**Exit criteria — met:**

- **The boundary held.** `git diff src/screens src/features` was **empty** across
  the whole swap. The Phase 1 repository boundary did what ADR 005 D6 designed it
  to do: the storage engine was replaced without a screen knowing.
- **110 tests passing** — the repository suite was refactored into a shared
  contract (`test/repositoryContract.js`) and now runs against **both** engines.
  Every ADR 007 guard, the repayment cap, soft-delete visibility and local-time
  month keys behave identically on arrays and on IndexedDB.
- Data survives a reload: a sale recorded through the UI was still there, along
  with `changes_since_export`.
- ADR 007 survives a reload: the reversal pair rendered intact, the reversed row
  offered no actions with its explanation, the reversal offered only Undo, and
  the repository refused edit/delete/re-reverse at the data layer too.
- The unique index **rejects a duplicate `name_key` outright** (`ConstraintError`)
  when inserted around `findOrCreateCustomer` — ADR 001 D3's guarantee is now a
  database constraint, not a convention.
- `?reset` re-seeds, `?empty` wipes, a plain reload preserves.
- Hand-entered data on an empty database survived a plain reload **with no seed
  data returning**.
- Light and dark both resolve; no console errors; build clean.

### Notes

- **Every mutation runs in a Dexie `rw` transaction.** `addTransaction` reads the
  derived balance to cap a repayment and then writes; the edit, delete and
  reverse paths read the reversal set and then write. Without a transaction two
  quick taps could act on the same pre-write state.
- **Derivations read whole tables** rather than range-querying `occurred_at`.
  Timestamps are UTC while months and days are bucketed in local time, and
  conflating the two is exactly the defect the Phase 1 review found in
  `activeDays`. At a few hundred rows a year a full read costs nothing.
- **`memoryRepository.js` stays** — it is now the test double and the reference
  the persistent implementation is measured against.
- Persistent storage was **denied** in the headless test browser, which was
  useful: it confirmed the warning renders. Worth re-checking on the actual
  phone, where an installed app is normally granted it.

### Phase 4 review — findings, all fixed

| | Finding | Resolution |
|---|---|---|
| `[x]` | **A missing settings row crashed the Dexie repository** with raw TypeErrors on `getSettings` and every write. Reachable in practice: a second tab loading `?empty` clears the shared database underneath a running one. | `settingsRow()` recreates it. Covered by `test/dexieRepository.test.js` — the in-memory engine keeps settings in a closure and cannot reach this state, so the shared contract could never catch it |
| `[x]` | **Two stacked notices cost 167px** and pushed the month figures and "Owed to you" below the fold on a 667px phone, quietly undoing ADR 002 D8 | Combined into one compact dismissible notice (85px). Month figures are above the fold again |
| `[x]` | **Four of five transaction indexes were never queried**, and `deleted_at` could never serve its apparent purpose — IndexedDB omits null-valued records, so it only ever held *deleted* rows | Schema version 2 drops them. `customers.name_key` stays; it is used and enforcing. Verified the v1→v2 upgrade preserved all 107 rows |
| `[x]` | Bundle grew 161 kB → 273 kB with Dexie | Vendor split: app code is now **10.5 kB gzipped** separately from 76 kB of vendor, so shipping a fix no longer re-downloads React and Dexie |

**Known limitation, accepted.** On a 667px screen "Owed to you" sits 10px clear
of the tab bar with no notice at all, so *any* banner pushes it below the fold.
The notice is dismissible and dismissal restores it (588px, fold at 601px). The
month figures — first in ADR 002 D8's ordering — stay visible either way.

**A correction to this review's own first pass:** it reported seed data present
in the production bundle. That was a false positive — `bread` matched inside
Dexie's `dbReadyPromise` and `reset` inside React's form handling. Searching for
distinctive strings returns zero. ADR 003 D7 holds.

---

## Phase 5 — Summary and export

Split into two slices. Export shipped first because it is what the gate is
actually waiting on — figures are reporting, and reporting is not what makes
real takings safe to record.

| | Task | File | Governing decision |
|---|---|---|---|
| `[x]` | SheetJS `.xlsx` export per plan §4 | `src/data/exportRows.js`, `src/lib/xlsx.js` | ADR 003 D5, 001 D5 |
| `[x]` | `loanCents` — the Loan column, including reversals | `src/data/derive.js` | plan §4.1 |
| `[x]` | `last_exported_at` + `changes_since_export` reset | `markExported()` on both engines | ADR 005 D3 |
| `[x]` | Export reachable in two taps | `src/screens/Summary.jsx` | ADR 005 D3 |
| `[x]` | Summary tab figures | same | ADR 002 D8, plan §5 |
| `[x]` | `creditGivenCents` / `repaymentCents` derivations | `src/data/derive.js` | plan §5 |
| `[x]` | Dismissible staleness nudge, with a one-tap action | `src/data/backupStatus.js`, `src/ui/Notice.jsx` | ADR 005 D3 |

**Exit criterion — met.** A generated `.xlsx` opens in the archive's layout and
its Loan total reconciles against the Credit tab: **R127 owed, R127 in the
column**, measured in the browser against IndexedDB, not against the test double.

- **SheetJS comes from the CDN tarball, pinned at 0.20.3.** The npm package is
  frozen at 0.18.5 and carries two CVEs (prototype pollution CVE-2023-30533,
  ReDoS CVE-2024-22363) — both on the *parsing* path, so unreachable while the
  app only writes, but live the day the deferred importer ships. `npm audit`
  reports 0 vulnerabilities on 0.20.3. Cost: a non-registry dependency, so the
  Phase 6 Vercel build must be able to reach cdn.sheetjs.com.
- **The archive header is `Expence`.** Corrected to `Expense` in the export; a
  column heading is structure. `Purcase` stays misspelled — that is a value in
  397 existing rows, and history is copied as it was.
- **Sheets are named `july 2026`.** Plan §4.2's "reuse the archive's names" rule
  can never fire under ADR 003 D7, and the archive's bare month names would
  collide in a second year. See the note in plan §4.2.
- Dates are local-time text, matching the archive and sidestepping SheetJS's
  UTC/local serial conversion.
- **SheetJS is dynamically imported into its own chunk.** The first build put it
  in `vendor` — the `manualChunks` rule was overriding the dynamic import — which
  took launch from 76 kB gzipped to 237 kB. Now it is 160 kB fetched only when a
  backup is actually taken. **Phase 6's service worker must precache that
  chunk**: an export that needs the network is not a backup for an offline-only
  app.
- 167 tests passing, up from 114. `markExported` is in the shared contract, so it
  runs against both engines.

### On the Summary screen's ordering

ADR 002 D8 puts figures first. That decision describes the **dashboard**, which
is Home, and Home implements it unchanged. On Summary the binding constraint is
ADR 005 D3 — the export must be reachable "in one or two taps, not buried" — and
with the figures above it the button fell below the fold on a 667px phone. The
figures lose nothing by sitting one flick down; the backup would have lost a
property an ADR asks for. No ADR is contradicted, so no new one was written.

### The nudge cadence

ADR 005 leaves "nudge cadence tuning" open. `src/data/backupStatus.js` is a pure
rule so the numbers can be argued about without touching a component:

- **Never backed up, with any unexported change** → nudge immediately. This is
  the state the Phase 5 gate exists to prevent.
- **7 days** since the last backup, or **50 changes** — three to ten days of work
  at ADR 002's measured 5–16 sales a day, so a busy week is caught before the
  calendar catches it.
- **Nothing changed since the last backup** → silent, however long ago it was.
  The failure mode worth designing against is not a missed nudge but one shown so
  often it gets dismissed unread.

The banner is the *same single banner* as the storage warning — the Phase 4
finding about two stacked notices costing 167px still binds, so the risks join
one sentence. It measures **85px carrying both risks plus a "Back up now" action**,
the same budget as before, and it is hidden on Summary itself, where the button it
points at is already on screen. The dismiss key carries the reason, so dismissing
"never backed up" does not also silence "not backed up in a week" later in the
same session.

### Defects found and fixed during Phase 5

| Defect | Fix |
|---|---|
| **The Loan column would not have cancelled a reversed credit sale.** A reversal stores a negated snapshot, so `owedCents` on it returns 0 rather than `-(price − paid)`: the spreadsheet would have kept the debt while the Credit tab correctly showed none. Caught by writing the reconciliation check as a test rather than a manual comparison. | `loanCents` negates the pair back before taking the shortfall. Verified by mutation — reintroducing the naive version fails both the unit test and the reconciliation test. |
| **The reconciliation test was initially vacuous.** The seed contains no reversals and no deletions, so the check that exists to catch the above never exercised it. | The fixture now reverses a partial sale and deletes an expense through the repository first. |
| **The Export button stuck on "Preparing…".** `setBusy(false)` ran only on the failure path. Every other sheet in the app unmounts when it saves, so none of them had to clear it; Summary stays on screen, and the button refused a second backup for the rest of the session. Found by clicking it, not by reading it. | Moved to a `finally`. |
| **The figures pushed the export 118px below the fold** on a 667px screen, so reaching the app's only backup needed a scroll first — the same class of regression the Phase 4 review caught, against ADR 005 D3 this time rather than ADR 002 D8. | Backup leads the Summary screen, figures follow. The button now sits 362px clear of the tab bar. See the note below on why this does not contradict ADR 002 D8. |
| **"Credit given R152 − Repayments R41" did not equal "Still owed R127"**, because the first two are this month's movement and the third is the all-time total. Correct, and unreadable — it looks like an arithmetic bug. | Relabelled "Given this month" / "Repaid this month" / "Still owed, all time". |
| The storage-only banner still offered "Back up now" immediately after a successful backup. | The action appears only when a backup is actually due. |

### Phase 5 review — findings

Reviewed against ADRs 001–008. Both reproduced by execution before being
recorded.

| | Finding | Resolution |
|---|---|---|
| `[x]` | **A row written during an export was reported as backed up.** The export read the ledger, built the file, then zeroed `changes_since_export` unconditionally — so a write landing in that window (a second tab, or a save while the share sheet was open) left the counter at 0 with the row absent from the file. Silent, and it left the nudge with nothing to say about a row that had no copy anywhere. | `exportSnapshot()` reads rows, customers and the counter in one transaction; `markExported(changes)` subtracts only what the file covered, flooring at zero (`remainingChanges` in `rows.js`). Both engines, five new contract tests. Re-running the original reproduction now reports 1 pending change instead of 0 |
| `[x]` | **`summarise` used two policies at once for a reversal crossing a month boundary.** Reversing a June sale in July left June reporting 1 sale that had been voided, and July reporting −R9 income against 0 sales — so summing every month reported a sale that never happened. The Phase 1 review's `saleCount` fix computes its exclusion set from the month's own rows, so it works only when both halves of the pair land in the same month — the only case it was tested against. The Credit tab and the export were unaffected; both derive from the whole ledger and still reconcile | Needed a decision about what a monthly figure means, so it went to an ADR rather than a patch: **[ADR 009](../009-corrections-book-in-the-current-month.md)**, accepted and implemented. `saleTally` books the −1 on the reversal's own month; `activeDays` no longer counts a day that carried only corrections. Seven cross-month tests, with the same-month case kept as a regression guard |

Everything else held. Checked by execution: no `/100` or `*100` outside
`money.js` (ADR 003 D4); the archive layout against the generated file's raw XML
(ADR 001 D5); contrast in both themes, worst pair 5.5:1 (ADR 002 D9); no seed
strings in the production bundle (ADR 003 D7); reversal pairs netting to zero in
the export (ADR 007).

> **GATE — lifted, once verified on the phone.** The export works and the data
> can leave the device. Worth taking the first real export *before* the first
> real sale, on the actual phone rather than the dev machine.

---

## Phase 6 — PWA, settings, deploy

| | Task | File | Governing decision |
|---|---|---|---|
| `[x]` | Manifest, icons, service worker | `vite.config.js`, `public/` | ADR 001 D1 |
| `[x]` | Settings — four preset values, gear on Home | `features/settings/SettingsSheet.jsx` | ADR 004 D3 |
| `[x]` | Update prompt rather than a silent reload | `hooks/useAppUpdate.js` | ADR 005 D2 |
| `[x]` | Deploy static build to Vercel | — | ADR 003 D6, 005 D2 |
| `[x]` | Install to home screen; verify in airplane mode | — | ADR 005 D1 |

**Exit met.** A changed preset survives a restart, verified. The deploy is live
at `cash-management-system-six.vercel.app` and was installed on the phone from
Chrome.

Using it there is what produced Phase 7: the launch felt slow and the installed
app could not be locked. Both were measured rather than assumed — see ADR 010.

**Offline is proven, though, and more directly than planned.** Rather than
simulating it, the preview server was *stopped* and the page reloaded: the shell
came back from cache, and **the export ran and stamped a backup with no server
reachable at all**. That closes the requirement Phase 5 handed over — SheetJS is
dynamically imported, so without precaching the first offline export would have
gone to the network and failed. `npm run verify:sw` now asserts it on every build
rather than leaving it to be remembered.

### Notes

- **`registerType: 'prompt'`**, not `autoUpdate`. A waiting worker is surfaced as
  a dismissible notice with a "Reload" action; reloading is the owner's call,
  because a silent reload can land under someone halfway through entering a sale.
  It takes the single banner slot when present — the Phase 4 finding about two
  stacked notices costing 167px still binds — and dismissing it reveals the
  data-at-risk banner beneath.
- **The gear sits on Home only.** The presets belong to the sale flow, which
  starts there; on the Ledger or Credit header it would be a control with nothing
  to do with the screen under it.
- **Presets are four numbered slots, not a list.** Nothing is sorted on save —
  ADR 004 D3 chose fixed positions because buttons that move under the thumb
  invite mis-taps at 5–16 sales a day. Verified: editing slots 1 and 4 left 2
  and 3 where they were.
- **`normalisePresets` does not require multiples of R15.** Every current value
  is one, but that is a fact about today's prices, not a rule ADR 004 D3 states,
  and enforcing it would block a legitimate price change.
- **Editing a preset does not count towards the backup nudge.** It is
  configuration, and would not alter a generated spreadsheet (ADR 005 D3).
- **`theme_color` is the app background, not the teal accent.** In standalone
  mode it colours the status bar, which sits directly above a background-coloured
  header; teal there reads as a mismatch rather than as branding.
- **The icon generator is not a dependency.** `@vite-pwa/assets-generator` pulls
  in sharp, whose libvips advisories are dev-only but avoidable for a tool run
  once a year. `npm run icons` installs it without touching the manifest and the
  PNGs are committed. `vite-plugin-pwa`'s own eight advisories
  (`brace-expansion`, inside workbox's build toolchain) are the unavoidable cost
  of the service worker. **The production tree stays at zero** —
  `npm audit --omit=dev`.

### Still to do — needs the owner

1. `git checkout master && git merge --ff-only phase-4-persistence`
2. `git push origin master` — nothing has been pushed since the initial commit.
   `transactions.xlsx` is gitignored, so no real takings leave the machine.
3. Import the repo in Vercel. Framework preset **Vite**, build `npm run build`,
   output `dist`, all auto-detected. No `vercel.json` is needed: the tabs are
   state, not routes, so there is nothing to rewrite.
4. Open the HTTPS URL on the phone, **Add to Home Screen**, then in airplane
   mode: record a sale and take an export.

The last step is what finally exercises `navigator.share` — the ADR 005 D3
behaviour that has never run on real hardware, because it needs a secure context
and the LAN dev server is not one. It is also when
`navigator.storage.persist()` should finally be granted, which the Phase 4 notes
flagged as untested.

> **The Phase 5 gate lifts after step 4**, not before.

---

## Phase 7 — Android app and the PIN lock

Governed by [ADR 010](../010-android-app-rather-than-installed-pwa.md).

| | Task | File | Governing decision |
|---|---|---|---|
| `[x]` | Native export route — write, then share the URI | `lib/xlsx.js` | ADR 010 D2 |
| `[x]` | Capacitor project, Android platform, plugins | `capacitor.config.json`, `android/` | ADR 010 D1 |
| `[x]` | Keep Capacitor off the web launch path | `vite.config.js` | ADR 010 D2 |
| `[x]` | Back button closes the sheet | `ui/Sheet.jsx`, `lib/backButton.js` | ADR 010 D4 |
| `[x]` | Persistent-storage warning suppressed on native | `hooks/usePersistentStorage.js` | ADR 010 D5 |
| `[x]` | PIN lock — hash, gate, settings | `lib/pin.js`, `hooks/useAppLock.js`, `ui/LockScreen.jsx` | ADR 010 D3 |
| `[x]` | APK builds | `scripts/build-apk.mjs` | ADR 010 D1 |
| `[x]` | First run asks for a name; Home greets it | `ui/WelcomeScreen.jsx`, `data/rows.js` | — |
| `[!]` | Install the APK; verify export, back, lock | — | ADR 010 D1–D4 |

**Exit — not met, and cannot be from here.** Everything verifiable in a browser
is verified: the lock screen renders with **no Rand amount anywhere in the DOM**
while locked, a wrong PIN is refused and the right one opens it, and the desktop
export still falls through to a download and stamps the backup. What is left is
Android-only surface — the share sheet, the back gesture, the two-minute
re-lock — and needs the APK on the phone.

### Notes

- **The export was rewired before the APK existed**, deliberately. In a WebView
  the old path failed *silently* — success toast, counter cleared, no file. ADR
  005 D1 makes that the worst failure this app has, so it was not acceptable to
  have an installable build with a broken backup, even briefly.
- **Two subtleties carry tests** rather than comments alone: base64 conversion is
  chunked, because the obvious version overflows the call stack somewhere above
  a hundred kilobytes and would first fail on a month worth backing up; and
  Android's "Share canceled" is reshaped into an `AbortError`, which is the name
  `Summary.jsx` uses to tell a change of mind from a failure.
- **A regression caught by reading the build output:** the dynamic
  `@capacitor/*` imports landed in `vendor`, costing every *web* launch 7 kB
  gzipped for a native bridge the browser can never use. Excluded in
  `vite.config.js` alongside SheetJS; `vendor` is back to 78.28 kB gzipped.
- **Capacitor 8 needs JDK 21**, not the 17 that is enough for plain Android
  work. Android Studio bundles one; `scripts/build-apk.mjs` finds it rather than
  hard-coding a machine path into the committed `gradle.properties`.
- **`capacitor.config.json` carries no comments** unlike every other config
  here. A `.js` config is loaded with `require()`, which returns
  `{ default: … }` for ESM in a `"type": "module"` package, so `appId` reads as
  missing. The reasoning lives in ADR 010 D1 instead.
- **The owner's name needed no ADR.** It replaces a hard-coded string in one
  header with a stored value and adds nothing to the model — no decision of the
  size `docs/` exists to record. The rule lives in `validateSettingsPatch`
  rather than either screen, because two screens write it (first run and
  Settings), which is exactly the case that placement was chosen for.
- **`owner_name` is deliberately not wired to `RECORDED_BY`.** That column
  attributes a row to whoever entered it (ADR 001 D6) and rows already written
  carry the old value. Letting a rename change the greeting is harmless; letting
  it disagree with history is not. They join up when there is genuinely more
  than one person, which is when D6's column starts earning its keep.

---

## Future versions — deliberately not built

As of **2026-07-28 the app does what the owner wants it to do.** That is a
position, not an accident: the list below is what was *considered and left out*,
and the standing preference is to keep it simple. Nothing here should be built
because it is written down — each needs a reason at the time.

Ordered by how much it would hurt to still be missing.

### 1. Restore from a backup — the one real gap

There is an export and nothing that reads one back. That was tolerable when the
ledger lived in a browser; under ADR 010 it sits in an Android app's private
storage, where **uninstalling the app destroys it**. Costs nothing today because
the phone is empty. Stops being free the moment it is not.

Not a simple inverse of the export. `exportRows.js` writes for a human in the
archive's shape (ADR 001 D5), which drops row IDs, `kind` as a field, and —
critically — `reverses_id`. A reversal row says it reverses *a purchase*, not
*which* one, so ADR 007's frozen pairs cannot be rebuilt from the file. The way
in is a second, machine-readable worksheet in the same workbook carrying the raw
rows; the human sheets stay exactly as they are, and the extra tab is what a
restore reads. Timestamps are local-time text over UTC storage, so a restore in
another timezone would shift.

### 2. Smaller, and only if wanted

| Item | Source | Note |
|---|---|---|
| Biometric unlock (fingerprint) | ADR 010 D3 | PIN shipped and is the fallback regardless; needs a third-party native plugin that works only in the APK |
| Importing the legacy `transactions.xlsx` | ADR 003 D7 | Would unlock the 397 rows from `Budget.py`. A *different* feature from the restore above, and it reverses a decision rather than filling a gap |
| Month selection on Summary | plan §5 | The Ledger already covers history |
| `recorded_by` follows the owner's name | ADR 001 D6 | Kept separate on purpose — see the Phase 7 notes |
| Signed release APK / Play Store | ADR 010 D1 | Debug-signed sideload is enough for one phone |

### 3. Previously rejected, still rejected

| Item | Source |
|---|---|
| Supabase backend | ADR 005 D6 — five-step path recorded if it is ever wanted |
| Per-product analytics | ADR 002 D3 |
| Quantity stepper / units sold | ADR 004 D4 |
| Trend charts | ADR 002 D8 |
| Today-only dashboard block | ADR 002 D8 |

---

## Decision log

Changes made during implementation that alter an ADR. Anything landing here
needs a new ADR before it is built.

| Date | Change | ADR |
|---|---|---|
| 2026-07-25 | Editing or deleting a reversed row desynchronised it from its reversal, corrupting income/expense figures. Fixing it narrows the freedom ADR 005 D4 granted. | **[ADR 007](../007-reversal-pairs-are-frozen.md) — accepted and implemented** |
| 2026-07-26 | `summarise` used two policies at once for a reversal crossing a month boundary: the money figures book it in the reversal's month, `saleCount` restates the source month. Picking one changes what a monthly figure means. | **[ADR 009](../009-corrections-book-in-the-current-month.md) — accepted and implemented** |

---

## Phase 1 review — findings

Reviewed against ADRs 001–006 on 2026-07-25. All findings reproduced by
execution before being recorded.

| | Finding | Resolution |
|---|---|---|
| `[x]` | Editing or deleting a reversed row corrupts income (`R1` instead of `R0`; deletion gives **−R9**) | ADR 007 accepted; guards implemented in `rows.js`, applied by the repository, 9 tests |
| `[x]` | `activeDays` bucketed on the UTC date while `monthKey` used local time | `dayKey` added; `monthKey` now derives from it, so they cannot disagree |
| `[x]` | Export counter only incremented on add, missing edits/deletes/reversals | Renamed `changes_since_export`; every mutation counts |
| `[x]` | `balanceDeltaCents` was dead code duplicating the live FIFO logic | Removed; its tests retargeted onto `summarise`/`totalOwedCents` |
| `[x]` | `saleCount` counted reversed sales, reporting "1 sale" beside R0 income | Reversed sales excluded; shared `reversedIds` helper |
| `[x]` | `customer_id` dropped on fully-paid sales at create but not on edit — a rule no ADR states | [ADR 008 D1](../008-open-items-resolved.md) — attached only while a balance exists; one `saleCustomer` function serves both paths |
| `[x]` | Seed data reused real customers' names against fabricated balances | [ADR 008 D2](../008-open-items-resolved.md) — replaced with invented names that appear nowhere in the archive |

**No findings remain open.**

## Phase 1 review — second pass (post ADR 007/008)

Phase 1's files changed after the first review — ADR 007's guards, ADR 008's
rules and Phase 2's overpayment clamp all landed in `rows.js` and `derive.js` —
so it was reviewed again against ADRs 001–008. All findings reproduced by
execution; **all six fixed.**

| | Finding | Resolution |
|---|---|---|
| `[x]` | **Reversing a soft-deleted row orphaned the reversal**, driving expenses to −R50. ADR 007 guarded reverse-then-delete but not delete-then-reverse. | Write paths resolve rows through `findLiveIndex`, which rejects deleted rows |
| `[x]` | `updateTransaction` / `deleteTransaction` / `reverseTransaction` ignored `deleted_at`, while `getTransaction` returned null — read and write sides disagreed about what existed | Same fix; read and write sides now agree |
| `[x]` | `recorded_by` could be overwritten by an edit patch, undermining ADR 001 D6's no-backfill intent | Frozen alongside `id`, `kind` and the reversal linkage |
| `[x]` | `customers.name_key` uniqueness was convention (only `findOrCreateCustomer` creates), not constraint — plan §3.2 says "unique index" | Phase 4 now explicitly required to declare the Dexie unique index (plan §3.2, §5 Phase 4) |
| `[x]` | `settings` carried no `created_at` / `updated_at`, unlike the other two tables | `buildSettings` stamps both; `saveSettings` preserves `created_at` |
| `[x]` | `changes_since_export` stayed 0 after seeding 107 rows — correct, but undocumented | Intent recorded where the field is defined: the counter measures unexported *work*, and seed rows are not work |

**ADR 002 D9 "high contrast" — now verified.** WCAG ratios measured for eight
foreground/background pairs in both themes; all pass AA. Body text 16.8:1
(light) and 17.1:1 (dark); weakest semantic colour 5.0:1. This closes an item
flagged unverified in the first review.

No new ADR was required — finding 1 implements ADR 007's existing intent rather
than narrowing anything further.

---

## Plan refinements

Changes to the implementation plan that do not touch any ADR. Plan updated to
match in each case.

| Date | Refinement | Why |
|---|---|---|
| 2026-07-25 | `reverses_kind` column added to `transactions` (plan §3.1) | Lets a reversal be interpreted without loading the row it reverses; keeps `derive.js` free of lookups |
| 2026-07-25 | Repository gains `getTransaction`, `listMonths`, `totalOwedCents`, `monthSummary` (plan §5) | Keeps data assembly out of components; all trivial in Dexie |
| 2026-07-25 | Every repository method is async, including in-memory | IndexedDB cannot answer synchronously — required for a zero-edit Phase 4 swap |

---

## Notes

| Date | Note |
|---|---|
| 2026-07-25 | ADRs 001–006 complete, no open items block the build. Mockup at `mockups/mockup.html` is the design reference. |
| 2026-07-25 | `toCents` needs two rounding steps, not one. `15.15 * 100` is `1514.9999999999998` and `1.005 * 100` is `100.49999999999999`; a single `Math.round` fixes the first and silently loses a cent on the second. Caught by a test. |
| 2026-07-25 | Seed default is 101, chosen so the *current* month contains expenses, repayments and partial payments. The underlying rates still match ADR 002 — expenses are rare enough that some seeds yield a month with none, leaving screens untestable. |
| 2026-07-25 | `newId()` falls back to `crypto.getRandomValues` because `crypto.randomUUID` is undefined outside a secure context — i.e. exactly when loading `npm run dev:phone` on a phone over the LAN. |

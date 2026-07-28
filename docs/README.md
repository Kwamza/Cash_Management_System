# Decision records

Design and technical decisions for turning the terminal app (`Budget.py` +
`transactions.xlsx`) into a mobile transaction keeper.

| ADR | Subject |
|---|---|
| [001](001-mobile-app-architecture.md) | Architecture — PWA, Supabase, offline-first, single user |
| [002](002-design-decisions.md) | Design — sale model, dashboard, presets, navigation |
| [003](003-technical-decisions.md) | Technical — React/Vite, auth, sync, money, export, hosting |
| [004](004-open-items-resolved.md) | Resolves all open items from 002 and 003 |
| [005](005-offline-only-first.md) | **Offline-only; Supabase dropped and deferred** |
| [006](006-home-screen-redesign.md) | **Home screen — inline actions, no "+", summary below** |
| [007](007-reversal-pairs-are-frozen.md) | Reversal pairs are frozen — narrows ADR 005 D4 |
| [008](008-open-items-resolved.md) | Resolves the open items from 007 (customer rule, seed names) |
| [009](009-corrections-book-in-the-current-month.md) | A reversal is reported in the month it was written, not the month it corrects |
| [010](010-android-app-rather-than-installed-pwa.md) | **Delivered as an Android app (Capacitor); PIN lock; native export** |

## Planning

| Document | Purpose |
|---|---|
| [Implementation plan](planning/implementation-plan.md) | Build phases, data model, export spec, ADR traceability |
| [Implementation status](planning/implementation-status.md) | Progress tracker — update as work lands |

**Where decisions were superseded:** ADR 002 Decision 3 (preset amounts) is
corrected by ADR 004 Decision 3. **ADR 005 removes the backend** — it supersedes
ADR 001 D2/D4/D6, ADR 003 D2/D3, and ADR 004 D2. **ADR 006 replaces the home
screen** — it supersedes ADR 002 D2/D7 and ADR 004 D1. Read 005 and 006 before
001–004, or you will build a sync layer and a "+" button that no longer exist.
The implementation plan's §1 lists everything not to build.

## The short version

A mobile-installable web app (PWA), React + Vite + Tailwind, hosted on Vercel as
static files. **All data lives on the phone in IndexedDB; there is no server and
no login.** Spreadsheet export is the backup.

The core insight driving the design: **82% of all activity is a single action —
a small sale — repeated 5 to 16 times a day.** So the home screen leads with
Sale / Expense / Repayment, the R15/R30/R45/R60 presets sit one tap inside Sale,
and a routine sale is three taps (ADR 006).

A sale records **price and amount paid separately**; the shortfall becomes debt
against a named customer. Repayments reduce that customer's total balance.

Money is stored as integer cents. Spreadsheet export is generated on the phone,
preserving the original `Date | Description | Expense | Income | Loan` layout,
one sheet per month — and since the phone is the only copy of the data, that
export is also the backup.

No historical data is migrated. `transactions.xlsx` is kept on disk as an
archive and is deliberately not committed. The outstanding customer balances
were written off rather than carried across — the app starts from zero.

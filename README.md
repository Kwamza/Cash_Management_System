# Cash Management System

A mobile-first web app for recording shop sales, expenses and customer credit
from a phone, at the counter. It replaces `Budget.py`, a terminal program that
could only run on the machine holding `transactions.xlsx`.

**All data lives on the phone. There is no server and no login.** The
spreadsheet export is the backup.

---

## The idea in one paragraph

The shop's activity is extremely lopsided: **82% of all entries are a single
action — a small sale — repeated 5 to 16 times a day**, almost always a multiple
of R15. Everything else (expenses, credit, repayments) is rare by comparison. So
the app is built around making that one action fast, and treats the rest as
ordinary forms.

A sale records **price and amount paid separately**. The difference becomes debt
against a named customer, which is how the shop actually runs — and something
the old program could not express.

## Screens

| Tab | What it does |
|---|---|
| **Home** | Record a sale, expense or repayment · this month's income, expenses and profit · total owed to you |
| **Ledger** | Every entry, grouped by day and filtered by month, with edit / reverse / delete |
| **Credit** | Who owes what, largest first, with repayments applied oldest-debt-first |
| **Summary** | Month figures and the spreadsheet export *(Phase 5)* |

## Running it

```bash
npm install
```

```bash
npm run dev
```

To use it on your phone while developing — same wifi, and the page hot-reloads
as you edit:

```bash
npm run dev:phone
```

Other commands:

| Command | What it does |
|---|---|
| `npm test` | Run the test suite (215 tests, no watch mode) |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run verify:sw` | Check the built service worker precaches the export (run after a build) |
| `npm run android:sync` | Build, then copy `dist/` into the Android project |
| `npm run android:apk` | The above, then build a debug APK |

## Building the Android app

The phone runs the app as a real Android package rather than an installed web
app — see [ADR 010](docs/010-android-app-rather-than-installed-pwa.md) for why.
The same `dist/` still deploys to Vercel for desktop; nothing about the web build
changed.

```bash
npm run android:apk
```

The APK lands at `android/app/build/outputs/apk/debug/app-debug.apk`. Copy it to
the phone and open it — sideloading needs "install unknown apps" allowed for
whatever app you transfer it with.

Needs the Android SDK and **a JDK 21 or newer**, which is what Capacitor 8
compiles against. Android Studio bundles a suitable one and `scripts/build-apk.mjs`
finds it automatically; set `JAVA_HOME` if yours is somewhere unusual.

Updates are no longer automatic on the phone: rebuild and reinstall. That is the
trade made in ADR 010 D1.

Data is stored in the browser's IndexedDB and survives a reload. In development
an empty database is seeded with invented data so the screens have something to
show; anything you enter by hand is left alone from then on.

| URL | Effect |
|---|---|
| `?reset` | Wipe and re-seed |
| `?empty` | Wipe and leave empty — the first-run state a real user gets |

## How it is built

React 18 + Vite + Tailwind, in **plain JavaScript** — the owner reads and
modifies this code personally, and TypeScript was judged to cut against that.
Money safety is bought instead with a single conversion module and tests.

```
src/
  data/          the only code that touches storage
    repository.js        the boundary every screen reads and writes through
    dexieRepository.js   the live implementation, on IndexedDB
    memoryRepository.js  the reference implementation, used by the tests
    db.js                IndexedDB schema
    derive.js            balances, income, FIFO — computed, never stored
    rows.js              row construction and the rules that must always hold
    seed.js              invented development data
  features/      entry flows: sale, expense, repayment, edit
  screens/       Home, Ledger, Credit
  hooks/         data loading
  lib/           money, dates, ids
  ui/            bottom sheet, toast
```

Three rules the code is organised around:

- **Money is integer cents, everywhere.** `lib/money.js` is the only place cents
  become Rand. Nothing else multiplies or divides by 100.
- **Balances are derived, never stored.** Any entry can be edited, so a cached
  balance would go stale the moment an amount changed.
- **Screens never touch storage.** Everything goes through `repository.js`. This
  was tested for real in Phase 4: swapping in-memory arrays for IndexedDB
  required no change to any screen. One test suite runs against both engines to
  keep it that way.

## Decision records

Every non-obvious choice is written down in [`docs/`](docs/README.md), including
the ones that were later reversed and why. Start with
[docs/README.md](docs/README.md) — but note that **ADR 005 removed the backend**
and **ADR 006 replaced the home screen**, so ADRs 001–004 describe things that no
longer exist. The supersession notes say which.

Implementation progress lives in
[docs/planning/implementation-status.md](docs/planning/implementation-status.md).

| Phase | | |
|---|---|---|
| 1 | Foundation — money, repository, derivations | ✅ |
| 2 | Home and the sale flow | ✅ |
| 3 | Ledger and Credit | ✅ |
| 4 | Persistence (Dexie / IndexedDB) | ✅ |
| 5 | Summary and spreadsheet export | — |
| 6 | Installable app, settings, deploy | — |

> **Not ready for real takings.** Entries now persist, but until the export ships
> in Phase 5 there is no way to get them off the phone — and the phone is the
> only copy. The app shows a notice saying so.

## The old program

`Budget.py`, `excel.py` and `transactions.xlsx` are the original terminal app and
its data, kept as an archive. **No historical data is migrated** — the new
database starts empty, a decision recorded in ADR 003 D7 along with what that
costs.

`mockups/mockup.html` is a throwaway single-file design mockup, kept because it
is the visual reference the build followed.

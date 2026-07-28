# ADR 010 — Delivered as an Android app, not an installed PWA

**Date:** 2026-07-28
**Status:** Accepted
**Owner:** Kwamza
**Reverses:** [ADR 001](001-mobile-app-architecture.md) Decision 1 · delivery as
an installable web app
**Prompted by:** using the deployed app on a phone

## Context

Phase 6 shipped the app to Vercel and it was installed on the owner's phone from
Chrome. Two complaints followed: it takes a long time to reach the home screen,
and it is not a real app, so an app lock cannot be put in front of it.

The first was measured against the live deployment rather than guessed at:

| | first visit (no service worker) | relaunch (service worker controlling) |
|---|---|---|
| TTFB | 21 ms | **7 ms** |
| DOMContentLoaded | 890 ms | **64 ms** |
| assets | from network | **4–5 ms each, all cache-served** |

The service worker is installed, active, controlling the page, all 14 entries
precached, every asset reporting `transferSize: 0` on relaunch. **The app itself
loads in 65 ms.** There is nothing left in the web build to optimise — painting
an app shell from `index.html`, or unblocking the render from the database read
in `main.jsx`, would shave milliseconds off 65 ms.

The wait is Chrome's WebAPK launch: tapping the icon boots the whole browser
process before the page gets a turn. It is not reachable from inside a PWA.

The second complaint has the same root, and is worse than it looks. A WebAPK is
a thin proxy to Chrome, so most app-lock tools cannot target it — but even one
that could would be decoration, because the WebAPK shares storage with Chrome
for the same origin. Anyone can open the Vercel URL in the browser and read the
whole ledger with the lock untouched.

## Decision 1 — Wrap `dist/` in Capacitor and install an APK

**Chosen:** Capacitor, producing a signed Android package, sideloaded. Vercel
stays, serving the same build as a web app.

**Alternatives considered:**

- *Trusted Web Activity (Bubblewrap / PWABuilder)* — a real package name, so an
  app lock works, and updates keep arriving from Vercel automatically. Rejected:
  it still runs Chrome underneath, so the launch cost is barely improved, and it
  still shares Chrome's storage for the origin, so the ledger stays readable
  from the browser. It fixes the symptom and neither cause.
- *Stay a PWA and accept both* — defensible while there was no data on the phone.
  Rejected now precisely because there is none yet: WebView storage is separate,
  so switching later would mean migrating a live ledger through an export path
  that has no import to match it.
- *React Native / Flutter* — ADR 001 D1 rejected these as disproportionate, and
  that reasoning still holds. This decision does not revisit it: the app remains
  the same React code, tested the same way. Only the shell changes.

**Rationale:** Capacitor removes the Chrome dependency rather than hiding it.
The assets load from the APK, the app has its own package name and process, and
its WebView storage is isolated from the browser — which closes the read-the-URL
hole as a side effect. It also fits ADR 005 D1 better than the status quo did:
an app whose premise is "no server" was being launched from one.

**Consequences:**

- Updates stop being automatic. `registerType: 'prompt'` and the notice in
  `useAppUpdate.js` were built for a web app that could push a new version at
  any time; in the APK the owner rebuilds and reinstalls. The update path is
  still live for the Vercel copy.
- The service worker does not register on Capacitor's custom scheme. This is
  harmless — `useAppUpdate.js` already swallows registration failures in
  production — and it is why one build can serve both channels rather than
  needing a native-only variant. The cost is ~15 kB of unused Workbox in the
  APK, accepted over maintaining two build configurations.
- `npm run verify:sw` still applies, unchanged, because the Vercel copy still
  depends on it.
- Building needs a JDK and the Android SDK on the machine. Both were already
  present.
- `capacitor.config.json` carries no comments, unlike every other config in this
  repo. Capacitor loads a `.js` config with `require()`, which returns
  `{ default: … }` for an ESM file in a `"type": "module"` package, so the
  settings arrive nested and `appId` reads as missing. A `.ts` config would work
  but would add TypeScript to a project with none. The reasoning that would have
  lived in comments is here instead: `appId` is `com.kwamza.cashmanagement` and
  is effectively permanent, since Android identifies an installed app by it —
  changing it installs a second app with its own empty database rather than
  renaming the first.

## Decision 2 — The export is rewired before the APK exists

**Chosen:** `exportLedger` gains a native route — Capacitor Filesystem plus
Share — tried ahead of the web ones, and the work was done and verified first.

**Rationale:** In an Android WebView, sharing files is unsupported and an anchor
download does nothing — **silently**, with the success toast still firing and
the change counter still cleared. ADR 005 D3 makes this export the entire backup
story and ADR 005 D1 makes the phone the only copy, so a silently dead export is
the worst failure this app has. It must not be possible to put real takings into
an APK whose backup does not work.

The native route does not fall through to the browser ones. Falling back would
reach the anchor download, which fails silently; failing loudly is the point.

**Consequences:**

- Two subtleties are load-bearing and are covered by tests in
  `test/xlsxExport.test.js`. Base64 conversion is chunked, because
  `String.fromCharCode(...bytes)` overflows the call stack somewhere above a
  hundred kilobytes — the naive version passes every small test and then fails
  on the first month worth backing up. And Android's "Share canceled" is
  reshaped into an `AbortError`, because `Summary.jsx` keys off that name to
  tell a change of mind from a failure.
- `@capacitor/*` is dynamically imported and excluded from the `vendor` chunk in
  `vite.config.js`. It arrived there by default and cost 7 kB gzipped on every
  *web* launch for a bridge the browser can never use.

## Decision 3 — A PIN inside the app, not only a lock outside it

**Chosen:** An optional PIN, off by default, checked on launch and again after
two minutes in the background.

**Alternatives considered:**

- *Rely on the Android app lock alone* — Decision 1 makes it work, and it is
  stronger than anything the app can do for itself. Rejected as the whole
  answer: it is a setting on someone else's app that this app cannot verify,
  enable, or depend on, and it does nothing for the Vercel copy.
- *Fingerprint via a biometrics plugin* — nicer at a counter with one hand busy.
  Deferred: it adds a third-party native dependency that works only in the APK,
  and the PIN would still be needed as the fallback.
- *Lock on every blur* — rejected. At a counter the phone gets flipped to
  WhatsApp to check a price and flipped straight back, mid-sale. A lock that
  demands a PIN several times per customer gets turned off, and protects
  nothing. Two minutes covers the flick across and back while still locking a
  phone left on the counter.

**Rationale:** The realistic threat is someone picking up the phone at the
counter and reading what the shop takes and who owes what. A PIN stops that. It
is explicitly **not** protection against someone who takes the phone away and
goes after the database: a PIN has at most a million possibilities and the hash
sits in the same IndexedDB as the ledger it guards. PBKDF2 at 200k iterations is
used anyway, because it costs five lines and makes that offline grind slow
rather than instant.

**Consequences:**

- **A forgotten PIN cannot be recovered.** The hash is one-way and the data is
  local, so the only way back in is clearing app data, which destroys the
  ledger. The settings screen says so before a PIN is chosen, not after.
- No lockout after N wrong attempts. The only person who will ever reach one is
  the owner mistyping, and locking them out of a ledger with no recovery path is
  a far worse outcome than the guessing it would prevent. Attempt-limiting
  belongs to the Android lock in front of this.
- The lock screen shows nothing about the ledger — not the figures, not the
  names, not whether any records exist. Verified by asserting no Rand amount
  appears anywhere in the DOM while locked.
- Changing or removing the PIN does not ask for the current one. Anyone at that
  screen is already past the lock, and could read the whole ledger anyway.
- `useAppLock` distinguishes "no PIN set" from "settings not loaded yet".
  Collapsing them unlocks on the first render and then never re-locks, because
  by the time the real answer arrives the gate is already open. A failed load
  releases the gate deliberately, so the error is reachable instead of sitting
  behind a blank screen.

## Decision 4 — Back closes the sheet

**Chosen:** Android's back gesture is handled in `src/ui/Sheet.jsx`, next to the
existing Escape handler.

**Rationale:** Registering any `backButton` listener suppresses Capacitor's
default, so once one exists it owns every press — and without one, back from an
open sale sheet quits the app and loses whatever was half-entered. Every entry
surface in the app is a `Sheet` (ADR 002 D4, ADR 006 D3), so "dismiss" is
written once.

Handlers carry a priority rather than sitting on a stack, because React runs
child effects before parent ones: a plain stack would place App's tab-navigation
handler above an open sheet's, and back would switch tabs behind the overlay.

**Consequences:**

- Back does not step backwards *inside* a sheet — from the sale flow's keypad to
  the presets, say. It dismisses. The keypad has its own Back control, and a
  gesture that sometimes rewinds a step and sometimes closes the whole thing is
  harder to predict than one that always closes.
- On the web this is inert. The app is one screen with tabs in state rather than
  routes, so there is no history to walk and a web back already means "leave".

## Decision 5 — Persistent storage is not asked about on native

**Chosen:** `usePersistentStorage` reports granted inside the APK.

**Rationale:** The ledger is app-private storage there, cleared on uninstall or
an explicit "Clear data" and never for space. There is no eviction to warn
about. Left alone, the WebView's `navigator.storage` answers for a browser that
is not there, refuses, and the owner gets a permanent warning that their records
may be deleted by a browser they are not using.

Reported as granted rather than unsupported because the banner in `App.jsx` keys
off a denial. A false alarm that never clears is worse than no alarm: it trains
the owner to ignore that banner, which is also where the ADR 005 D3 backup nudge
appears.

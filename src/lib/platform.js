/**
 * Which shell the app is running in (ADR 010).
 *
 * One `dist/` is delivered two ways: from Vercel as an installable web app, and
 * from inside the Android APK's WebView. Most of the app cannot tell the
 * difference and must not have to. A few edges genuinely differ — how a file
 * leaves the phone, whether the browser may evict the ledger, where the back
 * button goes — and those ask this.
 *
 * The native runtime injects `Capacitor` as a global before any app code runs,
 * so this answers correctly on the first call with nothing to await. Reading a
 * global rather than importing `@capacitor/core` also keeps the web bundle and
 * the Node test run free of native packages entirely, which is what lets the
 * same build serve both.
 */
export function isNative() {
  return Boolean(globalThis.Capacitor?.isNativePlatform?.());
}

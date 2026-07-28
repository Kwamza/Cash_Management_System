import { useCallback, useEffect, useRef, useState } from 'react';

import { isNative } from '../lib/platform.js';

/**
 * When the ledger is hidden behind the PIN (ADR 010).
 *
 * Locks on launch whenever a PIN is set, and again after the app has been away
 * long enough. "Away long enough" rather than "away at all" is the whole design
 * question here: at a counter the phone gets flipped to WhatsApp to check a
 * price and flipped straight back, mid-sale. Locking on every blur would make
 * the owner re-enter a PIN several times per customer, and a lock that gets in
 * the way that often gets turned off — which protects nothing.
 *
 * Two minutes is long enough to cover that flick across and back, short enough
 * that a phone left on the counter locks before anyone wanders past it.
 */
const GRACE_MS = 2 * 60 * 1000;

/**
 * @param {boolean|null} hasPin true, false, or null while settings are loading
 * @returns {{locked: boolean, unlock: () => void}}
 */
export default function useAppLock(hasPin) {
  /*
   * Starts locked, before the settings row has loaded. The alternative — start
   * unlocked and lock once `hasPin` arrives — shows the ledger for the frame or
   * two that read takes, which is the exact thing the lock is for.
   */
  const [locked, setLocked] = useState(true);
  const leftAt = useRef(null);

  /*
   * `=== false`, not `!hasPin`. The third state matters: while settings are
   * loading `hasPin` is null, and treating that as "no PIN set" would unlock on
   * the very first render and then never re-lock, because by the time the real
   * answer arrives the gate is already open. Only a definite "there is no PIN"
   * releases it.
   */
  useEffect(() => {
    if (hasPin === false) setLocked(false);
  }, [hasPin]);

  const unlock = useCallback(() => setLocked(false), []);

  useEffect(() => {
    // Nothing to re-lock when there is no PIN, and nothing known yet when null.
    if (hasPin !== true) return undefined;

    const left = () => {
      leftAt.current = Date.now();
    };

    const returned = () => {
      const away = leftAt.current === null ? 0 : Date.now() - leftAt.current;
      leftAt.current = null;
      if (away >= GRACE_MS) setLocked(true);
    };

    /*
     * `visibilitychange` covers both shells. In the browser it is the only
     * signal there is; in the WebView it fires too, and Capacitor's
     * `appStateChange` is added alongside it because the WebView does not
     * reliably report visibility when the *app* is backgrounded rather than the
     * page hidden. Both paths are idempotent — a doubled "left" only overwrites
     * a timestamp with a near-identical one.
     */
    const onVisibility = () => (document.hidden ? left() : returned());
    document.addEventListener('visibilitychange', onVisibility);

    /*
     * `cancelled` because the import is async and the effect may tear down
     * first — turning the PIN off and on again would otherwise leave the old
     * listener attached with no handle to remove it, and they would accumulate.
     * Same guard `usePersistentStorage` uses, for the same reason.
     */
    let cancelled = false;
    let removeNative;

    if (isNative()) {
      import('@capacitor/app')
        .then(({ App }) =>
          App.addListener('appStateChange', ({ isActive }) => {
            if (isActive) returned();
            else left();
          }),
        )
        .then((handle) => {
          if (cancelled) handle.remove();
          else removeNative = () => handle.remove();
        })
        // A lock that fails to arm is not worth crashing the ledger over; the
        // visibility listener above still covers the common case.
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      removeNative?.();
    };
  }, [hasPin]);

  return { locked, unlock };
}

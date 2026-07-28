import { useEffect, useState } from 'react';

import { isNative } from '../lib/platform.js';

/**
 * Ask the browser to keep this database (implementation plan §5 Phase 4).
 *
 * Without the persistent-storage grant, a browser is free to evict IndexedDB
 * when the device is low on space. For most apps that means a lost cache; here
 * it means the ledger, because the phone is the only copy (ADR 005 D1) and the
 * spreadsheet export is the only way data leaves it (ADR 005 D3).
 *
 * The result is checked rather than assumed — the request can be refused, and a
 * silent refusal is exactly the case worth knowing about.
 *
 * @returns {{checked: boolean, supported: boolean, granted: boolean}}
 */
export default function usePersistentStorage() {
  const [state, setState] = useState({ checked: false, supported: true, granted: false });

  useEffect(() => {
    let cancelled = false;

    const ask = async () => {
      /*
       * Inside the APK the question does not apply (ADR 010). The ledger is
       * app-private storage, which Android clears on uninstall or an explicit
       * "Clear data" and never for space — there is no eviction to warn about.
       *
       * Reported as granted rather than unsupported because the banner in
       * App.jsx keys off a *denial*, and the WebView's `navigator.storage`
       * exists but answers for a browser that isn't there. Left alone, it
       * refuses, and the owner gets a permanent warning that their records may
       * be deleted by a browser they are not using. A false alarm that never
       * clears is worse than no alarm: it trains the real ADR 005 D3 backup
       * nudge, which shares that banner, to be ignored.
       */
      if (isNative()) return { checked: true, supported: true, granted: true };

      if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
        // Notably includes any non-secure origin, so the LAN dev server on a
        // phone reports unsupported rather than denied.
        return { checked: true, supported: false, granted: false };
      }
      const already = await navigator.storage.persisted();
      const granted = already || (await navigator.storage.persist());
      return { checked: true, supported: true, granted };
    };

    ask()
      .then((result) => {
        if (cancelled) return;
        setState(result);
        if (import.meta.env.DEV) {
          console.info(
            `[storage] persistent storage: ${
              !result.supported ? 'unsupported here' : result.granted ? 'granted' : 'DENIED'
            }`,
          );
        }
      })
      .catch(() => {
        if (!cancelled) setState({ checked: true, supported: false, granted: false });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}

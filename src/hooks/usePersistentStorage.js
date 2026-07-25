import { useEffect, useState } from 'react';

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

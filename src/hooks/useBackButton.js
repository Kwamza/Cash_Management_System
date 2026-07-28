import { useEffect, useRef } from 'react';

import { registerBackHandler } from '../lib/backButton.js';

/**
 * Handle Android's back gesture while `active` (ADR 010).
 *
 * The callback is held in a ref so that a component passing an inline arrow —
 * which every caller does — does not deregister and re-register on every
 * render. Only `active` and `priority` move the registration.
 *
 * @param {boolean} active
 * @param {number} priority `SHEET` or `NAVIGATION` from lib/backButton.js
 * @param {() => void} onBack
 */
export default function useBackButton(active, priority, onBack) {
  const latest = useRef(onBack);
  latest.current = onBack;

  useEffect(() => {
    if (!active) return undefined;
    return registerBackHandler(priority, () => latest.current());
  }, [active, priority]);
}

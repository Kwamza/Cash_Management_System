import { useRegisterSW } from 'virtual:pwa-register/react';

/**
 * Whether a newer version of the app is sitting there waiting (ADR 001 D1).
 *
 * The service worker is registered with `registerType: 'prompt'`, so a new
 * build downloads in the background and then *waits* rather than taking over.
 * Reloading is the owner's call: ADR 005 D2 already notes that an update only
 * lands while the phone happens to be online, and doing it silently could
 * reload the page under someone halfway through entering a sale.
 *
 * Wrapped rather than used directly in `App` for two reasons. `virtual:` module
 * ids only exist inside a Vite build, so importing one into a component would
 * make that component unloadable from Node — and the test suite runs on plain
 * Node with no bundler. And it keeps the whole surface to two values, so the
 * component does not have to know what a service worker is.
 *
 * @returns {{updateReady: boolean, applyUpdate: () => void}}
 */
export default function useAppUpdate() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError(error) {
      // Worth seeing in dev; in production a failed registration means the app
      // still works, just without offline support, so it must not be fatal.
      if (import.meta.env.DEV) console.warn('[sw] registration failed', error);
    },
  });

  return {
    updateReady: needRefresh,
    // `true` tells workbox to activate the waiting worker and reload once it
    // has taken control.
    applyUpdate: () => updateServiceWorker(true),
  };
}

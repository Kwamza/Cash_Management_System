import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),

    /*
     * Installable, and working with no network at all (ADR 001 D1, ADR 005 D1).
     *
     * `prompt` rather than `autoUpdate`: a new version reaching the phone must
     * not reload the page under someone mid-sale. The waiting worker is
     * surfaced as a dismissible notice and the owner reloads when it suits
     * them — see src/hooks/useAppUpdate.js.
     */
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'icon.svg'],
      manifest: {
        name: 'Cash Management System',
        short_name: 'Cash',
        description: 'Shop sales, expenses and customer credit, recorded on this phone.',
        // The light palette from src/index.css rather than invented values, so
        // the splash screen matches the app it opens into. `theme_color` is the
        // app *background*, not the teal accent: in standalone mode it colours
        // the status bar, which sits directly above a background-coloured
        // header — a teal bar there would read as a mismatch rather than as
        // branding. A manifest carries only one of each, so index.html adds the
        // dark variant for the browser chrome (ADR 002 D9). Light-first, per
        // that ADR.
        background_color: '#f2f4f6',
        theme_color: '#f2f4f6',
        display: 'standalone',
        orientation: 'portrait',
        // The app is one screen with tabs in state, not routes, so there is
        // nothing deeper to start at.
        start_url: '/',
        scope: '/',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        /*
         * The SheetJS chunk must be in here. It is loaded by dynamic import so
         * it stays out of the launch path (see manualChunks below), which means
         * without precaching, the first export on a phone with no signal would
         * go to the network and fail — and an export that needs the network is
         * not a backup for an offline-only app (ADR 005 D1, D3).
         *
         * The default patterns already sweep it up at 493 kB, well under
         * Workbox's 2 MiB ceiling. Both facts are asserted by
         * `npm run verify:sw` rather than assumed, because this is the one
         * thing Phase 5 explicitly handed over.
         */
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        // Nothing here is fetched from anywhere else at runtime (ADR 005 D1),
        // so there is no runtime caching to configure. Precache is the whole
        // strategy.
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],

  build: {
    rollupOptions: {
      output: {
        /*
         * React and Dexie are most of the bundle and change only when they are
         * upgraded. Splitting them off means shipping a fix to the app costs a
         * few kilobytes rather than the whole thing — which matters once the
         * service worker in Phase 6 is caching this on a phone that may be on a
         * poor connection.
         */
        manualChunks(id) {
          if (!id.includes('node_modules')) return null;
          /*
           * SheetJS is bigger than the rest of the app put together and is
           * only needed when a backup is actually taken, so it must not join
           * `vendor` — naming it here would override the dynamic import in
           * src/lib/xlsx.js and pull it into the launch path. Returning null
           * lets Rollup give it its own chunk.
           *
           * Phase 6's service worker has to precache that chunk: an export
           * that needs the network is not a backup for an offline-only app.
           */
          if (id.includes('xlsx')) return null;
          /*
           * Capacitor, for the same reason and with a sharper edge: it is only
           * ever reached on Android, so naming it here would make every *web*
           * launch download a native bridge it can never use. It arrived in
           * `vendor` by default and cost 7 kB gzipped on the launch path before
           * this line existed.
           *
           * Its chunk is precached alongside SheetJS — the export is the one
           * thing that must work with no signal (ADR 005 D1, D3), and on
           * Android this is now part of it.
           */
          if (id.includes('@capacitor')) return null;
          return 'vendor';
        },
      },
    },
  },
});

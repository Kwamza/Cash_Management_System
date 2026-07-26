import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],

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
          return 'vendor';
        },
      },
    },
  },
});

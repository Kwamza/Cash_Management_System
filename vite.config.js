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
          if (id.includes('node_modules')) return 'vendor';
          return null;
        },
      },
    },
  },
});

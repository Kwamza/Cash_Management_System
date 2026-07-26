import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

/**
 * How the home-screen icons are made from `public/icon.svg`.
 *
 * The generator is **not** a dependency of this project. It pulls in sharp,
 * which carries a standing set of high-severity libvips advisories in its image
 * *decoding* path — dev-only and never bundled, but ten avoidable findings for
 * a tool that converts one SVG once a year is a poor trade. (`vite-plugin-pwa`
 * itself brings eight, via `brace-expansion` inside workbox's build toolchain.
 * Those are the unavoidable cost of the service worker; these were not. The
 * production tree stays at zero either way — check with
 * `npm audit --omit=dev`.)
 *
 * Run it on demand instead:
 *
 *     npm run icons
 *
 * which installs it without touching package.json, writes the PNGs into
 * `public/`, and leaves the manifest untouched. The generated files are
 * committed, so a normal install and build never need any of this.
 */
export default defineConfig({
  images: ['public/icon.svg'],
  preset: {
    ...minimal2023Preset,
    // Teal rather than the preset's white. A maskable icon is padded and then
    // composited onto its background, so leaving it white would put a shrunken
    // teal tile in a white field on any launcher that applies a circular mask.
    maskable: {
      sizes: [512],
      padding: 0.3,
      resizeOptions: { background: '#0f766e' },
    },
    apple: {
      sizes: [180],
      padding: 0.3,
      resizeOptions: { background: '#0f766e' },
    },
  },
});

/**
 * Assert the built service worker precaches what the app needs offline.
 *
 * Run after `npm run build`. Not part of `npm test`, which must not require a
 * build to have happened.
 *
 * This exists because of one requirement Phase 5 handed to Phase 6: SheetJS is
 * loaded by dynamic import so it stays out of the launch path, which means that
 * if the service worker does not precache its chunk, the first export on a
 * phone with no signal goes to the network and fails. An export that needs the
 * network is not a backup for an offline-only app (ADR 005 D1, D3) — and the
 * failure would only ever show up on a phone, offline, at the moment the owner
 * needed the backup most. So it is checked here instead.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const DIST = 'dist';
const failures = [];
const notes = [];

const read = (file) => {
  try {
    return readFileSync(join(DIST, file), 'utf8');
  } catch {
    return null;
  }
};

const sw = read('sw.js');
if (!sw) {
  failures.push('dist/sw.js is missing — did the build run, and is VitePWA still configured?');
}

// Workbox writes the precache list into its own manifest file and imports it.
const manifestName = readdirSync(DIST).find((f) => /^workbox-.*\.js$/.test(f));
const entries = sw ? [...sw.matchAll(/"(?:url|revision)":\s*"([^"]+)"/g)].map((m) => m[1]) : [];
const precached = sw ? (sw.match(/self\.__WB_MANIFEST|precacheAndRoute/) ? entries : []) : [];

const assets = (() => {
  try {
    return readdirSync(join(DIST, 'assets'));
  } catch {
    return [];
  }
})();

/** The chunk names that must survive with no network. */
const required = [
  { label: 'SheetJS chunk (the export, ADR 005 D3)', match: /^xlsx-.*\.js$/ },
  { label: 'app code', match: /^index-.*\.js$/ },
  { label: 'vendor chunk (React, Dexie)', match: /^vendor-.*\.js$/ },
  { label: 'stylesheet', match: /^index-.*\.css$/ },
];

for (const { label, match } of required) {
  const file = assets.find((name) => match.test(name));
  if (!file) {
    failures.push(`no built file matching ${match} — expected the ${label}`);
    continue;
  }
  if (sw && !sw.includes(file)) {
    failures.push(`${label} is NOT precached: ${file} does not appear in dist/sw.js`);
  } else {
    notes.push(`precached  ${file}  (${label})`);
  }
}

if (sw && !sw.includes('index.html')) {
  failures.push('index.html is not precached, so the app shell will not open offline');
}

if (manifestName) notes.push(`workbox runtime: ${manifestName}`);

for (const note of notes) console.log('  ' + note);

if (failures.length > 0) {
  console.error('\nService worker verification FAILED:');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}

console.log('\nService worker precaches the app shell and the export. Offline-safe.');

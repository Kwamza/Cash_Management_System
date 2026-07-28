/**
 * The `.xlsx` file itself (ADR 003 D5, ADR 005 D3).
 *
 * The only module that imports SheetJS, and the only one that touches the
 * browser's file APIs. Everything about *what* goes in the spreadsheet lives in
 * `src/data/exportRows.js`, which is pure and tested in Node; this module is the
 * edge that turns those rows into bytes and hands them to the phone.
 *
 * Under ADR 005 D1 the phone is the only copy of this data, so this file is the
 * app's entire durability story. It errs towards producing *something* — a
 * generated workbook that is slightly wrong is recoverable, a failed export is
 * not.
 *
 * **SheetJS is loaded dynamically**, so it lands in its own chunk rather than in
 * the bundle every launch pays for. Phase 6's service worker must precache that
 * chunk: an export that needs the network is not a backup for an offline-only
 * app.
 *
 * Since ADR 010 there are two shells to get the file out of, and they share no
 * API: the browser has `navigator.share` and anchor downloads, the Android
 * WebView has neither and needs Capacitor's Filesystem and Share plugins. Only
 * `exportLedger` knows that. `buildWorkbook` above it is pure bytes and is
 * round-tripped in Node by `test/xlsxExport.test.js`, which is why the platform
 * split lands here rather than anywhere further in.
 */

import { exportSheets } from '../data/exportRows.js';
import { isNative } from './platform.js';

const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Shown as the share sheet's heading, on both platforms. */
const SHARE_TITLE = 'Cash Management backup';

/** `cash-management-2026-07-26.xlsx` — sorts chronologically in a file list. */
export function exportFilename(now = new Date()) {
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
  return `cash-management-${stamp}.xlsx`;
}

/**
 * Build the workbook as raw bytes.
 *
 * Separate from delivering it so the tests can assert on a real file without a
 * browser — `test/xlsxExport.test.js` reads the result back through SheetJS.
 *
 * @param {import('../data/derive.js').Transaction[]} transactions
 * @param {{id: string, name: string}[]} customers
 * @returns {Promise<Uint8Array>}
 */
export async function buildWorkbook(transactions, customers) {
  const XLSX = await import('xlsx');
  const book = XLSX.utils.book_new();

  for (const sheet of exportSheets(transactions, customers)) {
    // Dates are already formatted as local-time text by exportRows, so no cell
    // is a date type and SheetJS never runs its UTC/local serial conversion.
    const worksheet = XLSX.utils.aoa_to_sheet(sheet.rows);
    XLSX.utils.book_append_sheet(book, worksheet, sheet.name);
  }

  return XLSX.write(book, { bookType: 'xlsx', type: 'array' });
}

/**
 * Build the spreadsheet and get it off the phone.
 *
 * Share first, download second. ADR 005 D3 is explicit that what makes this a
 * backup is the file being "shared to email, WhatsApp, or cloud storage" — a
 * file sitting in the phone's own Downloads folder is still on the phone that
 * gets lost, which is the risk ADR 005 D1 accepted this feature as the answer
 * to. The download path is the fallback for desktop and for browsers without
 * file sharing.
 *
 * Three routes, most specific first. The native one is not a fallback chain
 * like the other two: inside the WebView neither `navigator.share` nor an
 * anchor download works, and the anchor fails *silently* — no error, no file,
 * and the caller would still report success. So on native this either shares or
 * throws, and the browser routes are never reached.
 *
 * @returns {Promise<{delivered: 'shared'|'downloaded'}>}
 */
export async function exportLedger(transactions, customers) {
  const bytes = await buildWorkbook(transactions, customers);
  const filename = exportFilename();

  if (isNative()) {
    await shareNative(bytes, filename);
    return { delivered: 'shared' };
  }

  const file = new File([bytes], filename, { type: MIME });

  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: SHARE_TITLE });
      return { delivered: 'shared' };
    } catch (err) {
      // Dismissing the share sheet rejects with AbortError. That is the owner
      // changing their mind, not a failure — anything else falls through to a
      // download rather than losing the export they asked for.
      if (err?.name === 'AbortError') throw err;
    }
  }

  download(bytes, filename);
  return { delivered: 'downloaded' };
}

/**
 * The Android route: write the file, then hand its URI to the share sheet.
 *
 * Imported dynamically for the same reason SheetJS is — these packages exist
 * only in the APK, and a static import would drag them into the web bundle and
 * into the Node test run, both of which have no idea what a Capacitor plugin
 * is. `isNative()` has already established there is a runtime to provide them.
 */
async function shareNative(bytes, filename) {
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share'),
  ]);

  /*
   * Cache, not Documents. The file only has to live long enough for the share
   * sheet to pass it to WhatsApp or Drive, and Android reclaims the cache on
   * its own afterwards. Writing somewhere permanent would leave a second copy
   * on the same phone — which ADR 005 D1 has already established is the thing
   * that gets lost, so it would look like a backup without being one.
   */
  await Filesystem.writeFile({
    path: filename,
    data: toBase64(bytes),
    directory: Directory.Cache,
  });

  const { uri } = await Filesystem.getUri({ path: filename, directory: Directory.Cache });

  try {
    await Share.share({ title: SHARE_TITLE, files: [uri] });
  } catch (err) {
    throw asAbortIfCancelled(err);
  }
}

/**
 * Make a dismissed Android share sheet look like a dismissed web one.
 *
 * The web API rejects with a DOMException named `AbortError`; Android rejects
 * with a plain Error reading "Share canceled". `Summary.jsx` keys off that name
 * to tell "changed my mind" — say nothing, leave the change counter alone —
 * from "the backup failed", which shows an error. Without this, backing out of
 * the share sheet would report a failure that did not happen.
 *
 * Exported for `test/xlsxExport.test.js`. `exportLedger` itself can only be
 * exercised on a device, but these two helpers are where its subtle failures
 * live, so they are reachable from Node on purpose.
 */
export function asAbortIfCancelled(err) {
  if (!/cancel/i.test(err?.message ?? '')) return err;
  const aborted = new Error(err.message);
  aborted.name = 'AbortError';
  return aborted;
}

/**
 * Capacitor's Filesystem writes base64 text, not bytes.
 *
 * Chunked on purpose. `String.fromCharCode(...bytes)` spreads every byte as a
 * separate argument, and a workbook of a few hundred kB overflows the call
 * stack — so the naive version works all through testing and then throws on the
 * first month big enough to matter. This is the app's only backup; it must not
 * have a size at which it starts failing.
 *
 * Exported so a test can push a workbook-sized array through it — see
 * `asAbortIfCancelled` above.
 */
export function toBase64(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const CHUNK = 0x8000;
  let binary = '';

  for (let i = 0; i < view.length; i += CHUNK) {
    binary += String.fromCharCode(...view.subarray(i, i + CHUNK));
  }

  return btoa(binary);
}

function download(bytes, filename) {
  const url = URL.createObjectURL(new Blob([bytes], { type: MIME }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  // Revoked on the next tick: Safari abandons the download if the URL dies
  // while the click is still being handled.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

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
 */

import { exportSheets } from '../data/exportRows.js';

const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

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
 * @returns {Promise<{delivered: 'shared'|'downloaded'}>}
 */
export async function exportLedger(transactions, customers) {
  const bytes = await buildWorkbook(transactions, customers);
  const filename = exportFilename();
  const file = new File([bytes], filename, { type: MIME });

  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Cash Management backup' });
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

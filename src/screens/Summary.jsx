import { useState } from 'react';

import { getRepository } from '../data/repository.js';
import { shortDate } from '../lib/dates.js';
import { exportLedger } from '../lib/xlsx.js';

/**
 * Summary — the export lives here (ADR 005 D3).
 *
 * This is the app's backup, not a convenience: under ADR 005 D1 the phone is
 * the only copy of the ledger, and this screen is the only way anything leaves
 * it. ADR 005 D3 asks for it in one or two taps; Summary tab → Export is two.
 *
 * The month figures specified by ADR 002 D8 land in the next slice. Export
 * shipped first because it is what the Phase 5 gate is actually waiting on —
 * figures are reporting, and reporting is not what makes real takings safe to
 * record.
 */
export default function Summary({ data, onSaved }) {
  const [busy, setBusy] = useState(false);
  const { settings } = data;
  const pending = settings.changes_since_export;

  const exportNow = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const repo = getRepository();
      const [transactions, customers] = await Promise.all([
        repo.listTransactions(),
        repo.listCustomers(),
      ]);

      const { delivered } = await exportLedger(transactions, customers);
      // Only after the file actually exists. Stamping first would tell the
      // owner they had a backup when a failure meant they had nothing.
      await repo.markExported();
      onSaved(delivered === 'shared' ? 'Backup shared' : 'Backup saved to your phone');
    } catch (err) {
      // Dismissing the share sheet is a change of mind, not a failure — say
      // nothing and leave the counter where it was.
      if (err?.name !== 'AbortError') onSaved(err.message);
    } finally {
      // In `finally`, not on the failure path only. The sheets elsewhere in the
      // app unmount when they save, so they never have to clear this; Summary
      // stays on screen, and without this the button sits on "Preparing…" and
      // refuses a second backup for the rest of the session.
      setBusy(false);
    }
  };

  return (
    <>
      <div className="rounded-2xl border border-line bg-card px-4 py-4">
        <h2 className="text-base font-semibold">Back up your records</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-muted">
          Saves every entry to a spreadsheet you can send to WhatsApp, email or Drive. This phone is
          the only place your records live, so this is the copy that survives if it is lost.
        </p>

        <button
          type="button"
          onClick={exportNow}
          disabled={busy}
          className="mt-3.5 w-full rounded-2xl bg-accent py-3.5 text-base font-bold text-accent-ink disabled:opacity-40"
        >
          {busy ? 'Preparing…' : 'Export spreadsheet'}
        </button>
      </div>

      <div className="mt-3 rounded-2xl border border-line bg-card px-4 py-3">
        <Row label="Last backup" value={settings.last_exported_at ? shortDate(settings.last_exported_at) : 'Never'} />
        <Row
          label="Changes since then"
          value={pending === 0 ? 'None' : `${pending} ${pending === 1 ? 'change' : 'changes'}`}
          tone={pending > 0 ? 'out' : undefined}
        />
      </div>
    </>
  );
}

function Row({ label, value, tone }) {
  return (
    <div className="flex items-center justify-between py-1">
      <span className="text-muted">{label}</span>
      <b className={`tabular ${tone === 'out' ? 'text-money-out' : ''}`}>{value}</b>
    </div>
  );
}

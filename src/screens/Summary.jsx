import { useState } from 'react';

import { getRepository } from '../data/repository.js';
import { shortDate } from '../lib/dates.js';
import { formatRand } from '../lib/money.js';
import { exportLedger } from '../lib/xlsx.js';

/**
 * Summary — this month's figures, and the export (ADR 002 D8, ADR 005 D3).
 *
 * The figures are the same month Home reports, in more detail: Home answers
 * "how did today's trading go" in three numbers, this answers "what happened
 * this month" including the credit position, which Home only summarises as one
 * total owed.
 *
 * The export is the app's backup, not a convenience: under ADR 005 D1 the phone
 * is the only copy of the ledger, and this screen is the only way anything
 * leaves it. ADR 005 D3 asks for it in one or two taps, so the backup card must
 * stay above the fold — the figures above it are deliberately compact for that
 * reason.
 *
 * Only the current month is shown. Browsing history is the Ledger's job, and
 * ADR 002 D8 explicitly defers trend charts.
 */
export default function Summary({ data, onSaved }) {
  const [busy, setBusy] = useState(false);
  const { settings, summary, owedCents } = data;
  const pending = settings.changes_since_export;

  const exportNow = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const repo = getRepository();
      // One consistent read: the rows written to the file and the change count
      // they account for have to come from the same instant, or the stamp that
      // follows can claim a row is backed up that never reached the file.
      const { transactions, customers, changes } = await repo.exportSnapshot();

      const { delivered } = await exportLedger(transactions, customers);
      // Only after the file actually exists. Stamping first would tell the
      // owner they had a backup when a failure meant they had nothing.
      await repo.markExported(changes);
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
      {/*
        Backup leads, before the figures.

        ADR 002 D8 puts figures first, but that decision describes the
        *dashboard*, which is Home — and Home implements it. Here the binding
        constraint is ADR 005 D3: the export must be reachable "in one or two
        taps, not buried". With the figures above it the button landed 118px
        below the fold on a 667px screen, so reaching the app's only backup
        needed a scroll first. The figures lose nothing by sitting one flick
        down; the backup would have lost the property an ADR asks for.

        Status and action share a card: the state of the backup is the reason to
        press the button, so it belongs beside it rather than in a card of its
        own underneath.
      */}
      <SectionLabel>Backup</SectionLabel>
      <Card>
        <Row
          label="Last backup"
          value={settings.last_exported_at ? shortDate(settings.last_exported_at) : 'Never'}
          tone={settings.last_exported_at ? undefined : 'out'}
        />
        <Row
          label="Changes since then"
          value={pending === 0 ? 'None' : `${pending} ${pending === 1 ? 'change' : 'changes'}`}
          tone={pending > 0 ? 'out' : undefined}
        />

        <button
          type="button"
          onClick={exportNow}
          disabled={busy}
          className="mt-3 w-full rounded-2xl bg-accent py-3.5 text-base font-bold text-accent-ink disabled:opacity-40"
        >
          {busy ? 'Preparing…' : 'Export spreadsheet'}
        </button>
        <p className="mt-2 text-center text-[12px] leading-snug text-muted">
          Send it to WhatsApp, email or Drive. This phone is the only place your records live.
        </p>
      </Card>

      <SectionLabel>This month</SectionLabel>
      <Card>
        <Row label="Income" cents={summary.incomeCents} />
        <Row label="Expenses" cents={summary.expenseCents} />
        <Row
          label="Profit"
          cents={summary.profitCents}
          tone={summary.profitCents >= 0 ? 'in' : 'out'}
          divided
        />
        <Row label="Sales" value={summary.saleCount} divided />
        <Row
          label="Days traded"
          value={summary.activeDays}
          // Takings over the days actually traded, not over the calendar — a
          // shop shut half the month is not averaging half as well, it is
          // trading on fewer days.
          hint={
            summary.activeDays > 0
              ? `${formatRand(Math.round(summary.incomeCents / summary.activeDays))} a day`
              : null
          }
        />
      </Card>

      {/*
        The first two rows are this month's movement; "Still owed" is the
        running total across every month, which is the figure ADR 002 D8 calls
        most at risk of being wrong. They will not add up, and the labels have
        to say so — R152 given and R41 repaid beside R127 owed reads as a bug
        unless it is clear the last one is not this month's arithmetic.
      */}
      <SectionLabel>Credit</SectionLabel>
      <Card>
        <Row label="Given this month" cents={summary.creditGivenCents} />
        <Row label="Repaid this month" cents={summary.repaymentsCents} />
        <Row label="Still owed, all time" cents={owedCents} tone="out" divided />
      </Card>
    </>
  );
}

function SectionLabel({ children }) {
  return (
    <h2 className="mt-4 mb-2 px-1 text-xs font-bold uppercase tracking-wide text-muted first:mt-1">
      {children}
    </h2>
  );
}

function Card({ children }) {
  return <div className="rounded-2xl border border-line bg-card px-4 py-3">{children}</div>;
}

/**
 * One figure. Takes either `cents` — formatted through the money module, since
 * nothing outside it divides by 100 (ADR 003 D4) — or a plain `value` for counts
 * and dates, which are not money and must not be formatted as though they were.
 */
function Row({ label, cents, value, tone, hint, divided }) {
  const toneClass = tone === 'in' ? 'text-money-in' : tone === 'out' ? 'text-money-out' : '';
  return (
    <div
      className={`flex items-center justify-between py-1 ${
        divided ? 'mt-1.5 border-t border-line pt-2.5' : ''
      }`}
    >
      <span className="text-muted">
        {label}
        {hint ? <span className="ml-1.5 text-[12px] opacity-70">· {hint}</span> : null}
      </span>
      <b className={`tabular ${toneClass}`}>{cents === undefined ? value : formatRand(cents)}</b>
    </div>
  );
}

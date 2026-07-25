import { useState } from 'react';

import { dayKey, owedCents, reversedIds } from '../data/derive.js';
import { getRepository } from '../data/repository.js';
import EditSheet from '../features/ledger/EditSheet.jsx';
import useMonthTransactions from '../hooks/useMonthTransactions.js';
import { dayLabel, shortDate, shortMonthLabel } from '../lib/dates.js';
import { formatRand } from '../lib/money.js';

/**
 * The Ledger — one continuous log, filtered by month for display (ADR 001 D5).
 *
 * Entry actions follow ADR 005 D4 and ADR 007:
 *
 *   ordinary row   Edit · Reverse · Delete, all unconditional
 *   reversed row   none — frozen, with the reason shown
 *   reversal row   Undo reversal only (ADR 007 D2)
 *
 * There is no pending/synced state anywhere. ADR 005 removed the server, so
 * every row is equally and permanently local.
 */
export default function Ledger({ data, month, onMonthChange, onSaved }) {
  const [openId, setOpenId] = useState(null);
  const [editing, setEditing] = useState(null);
  const { rows, error } = useMonthTransactions(month, data.version);

  // The current month and the month being viewed always have a chip, even when
  // neither holds any rows — otherwise deleting the last entry of a month makes
  // its chip disappear while it is still the one selected.
  const months = [...new Set([data.month, month, ...data.months])].sort().reverse();
  const customerName = (id) => data.customers.find((c) => c.id === id)?.name ?? 'someone';

  // Computed once per render rather than per row — a busy month is well over a
  // hundred entries, and both of these are whole-list scans.
  const reversed = rows ? reversedIds(rows) : new Set();
  const byId = new Map((rows ?? []).map((row) => [row.id, row]));

  const act = async (action, id) => {
    try {
      const repo = getRepository();
      if (action === 'delete') {
        await repo.deleteTransaction(id);
        onSaved('Entry deleted');
      } else if (action === 'undo') {
        await repo.deleteTransaction(id);
        onSaved('Reversal undone');
      } else if (action === 'reverse') {
        await repo.reverseTransaction(id);
        onSaved('Reversal recorded');
      }
      setOpenId(null);
    } catch (err) {
      onSaved(err.message);
    }
  };

  return (
    <>
      <div className="flex gap-2 overflow-x-auto pb-2.5">
        {months.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => onMonthChange(key)}
            className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-semibold ${
              key === month ? 'border-ink bg-ink text-bg' : 'border-line bg-card text-muted'
            }`}
          >
            {shortMonthLabel(key, key.slice(0, 4) !== data.month.slice(0, 4))}
          </button>
        ))}
      </div>

      {error ? (
        <p className="mt-8 text-center text-money-out">Could not load this month: {error.message}</p>
      ) : null}

      {rows === null && !error ? <p className="mt-8 text-center text-muted">Loading…</p> : null}

      {rows !== null && rows.length === 0 ? (
        <EmptyMonth isCurrent={month === data.month} />
      ) : null}

      {rows !== null && rows.length > 0
        ? groupByDay(rows).map(([day, entries]) => (
            <section key={day}>
              <h3 className="mt-4 mb-1.5 px-1 text-xs font-bold uppercase tracking-wide text-muted">
                {dayLabel(entries[0].occurred_at)}
              </h3>
              {entries.map((tx) => (
                <Entry
                  key={tx.id}
                  tx={tx}
                  reversed={reversed.has(tx.id)}
                  source={byId.get(tx.reverses_id) ?? null}
                  customerName={customerName}
                  open={openId === tx.id}
                  onToggle={() => setOpenId(openId === tx.id ? null : tx.id)}
                  onEdit={() => {
                    setEditing(tx);
                    setOpenId(null);
                  }}
                  onAct={act}
                />
              ))}
            </section>
          ))
        : null}

      <EditSheet
        open={editing !== null}
        transaction={editing}
        customers={data.customers}
        onCancel={() => setEditing(null)}
        onSaved={(message) => {
          setEditing(null);
          onSaved(message);
        }}
      />
    </>
  );
}

function Entry({ tx, reversed, source, customerName, open, onToggle, onEdit, onAct }) {
  const isReversal = tx.kind === 'reversal';
  const view = describe(tx, customerName, source);

  return (
    <div
      className={`mb-2 rounded-2xl border bg-card px-3.5 py-3 ${
        reversed ? 'border-dashed border-line opacity-60' : 'border-line'
      }`}
    >
      <button type="button" onClick={onToggle} className="w-full text-left">
        <div className="flex items-baseline justify-between gap-3">
          <span className={`font-semibold ${reversed ? 'line-through' : ''}`}>
            {view.title}
          </span>
          <span className={`tabular shrink-0 font-bold ${view.tone}`}>{view.amount}</span>
        </div>
        {view.note ? <p className="mt-1 text-[13px] text-muted">{view.note}</p> : null}
        {reversed ? <Badge>Reversed</Badge> : null}
        {isReversal ? <Badge>Reversal</Badge> : null}
      </button>

      {open ? (
        <div className="mt-2.5 border-t border-line pt-2.5">
          {reversed ? (
            // ADR 007 D1 — the pair is a completed statement. Saying why, so a
            // missing action does not read as a bug.
            <p className="text-[13px] text-muted">
              This entry was reversed, so it can no longer be edited or deleted. Record a new
              entry to correct it, or open its reversal and undo that.
            </p>
          ) : isReversal ? (
            <div className="flex gap-2">
              <Action onClick={() => onAct('undo', tx.id)} danger>
                Undo reversal
              </Action>
            </div>
          ) : (
            <div className="flex gap-2">
              <Action onClick={onEdit}>Edit</Action>
              <Action onClick={() => onAct('reverse', tx.id)}>Reverse</Action>
              <Action onClick={() => onAct('delete', tx.id)} danger>
                Delete
              </Action>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

/**
 * How a row reads in the list.
 *
 * A reversal names the entry it cancels and its date rather than pointing at a
 * position — reversals carry the time they were written, so they sort to the
 * top of the newest-first list and are rarely adjacent to their source
 * (ADR 004 D2's surviving consequence: pair them visibly).
 */
function describe(tx, customerName, source) {
  if (tx.kind === 'sale') {
    const owed = owedCents(tx);
    return {
      title: tx.description,
      amount: `+${formatRand(tx.paid_cents)}`,
      tone: 'text-money-in',
      // ADR 002 D1 — a partial payment stays one transaction, so it shows as
      // one row carrying both halves.
      note:
        owed > 0
          ? `Price ${formatRand(tx.price_cents)} · paid ${formatRand(tx.paid_cents)} · ${customerName(
              tx.customer_id,
            )} owes ${formatRand(owed)}`
          : null,
    };
  }
  if (tx.kind === 'expense') {
    return {
      title: tx.description,
      amount: `−${formatRand(tx.paid_cents)}`,
      tone: 'text-money-out',
      note: null,
    };
  }
  if (tx.kind === 'repayment') {
    return {
      title: tx.description,
      amount: `+${formatRand(tx.paid_cents)}`,
      tone: 'text-info',
      note: 'Repayment — reduces the balance, oldest debt first',
    };
  }
  return {
    title: tx.description,
    amount: formatRand(tx.paid_cents),
    tone: 'text-muted',
    note: source
      ? `Cancels "${source.description}" from ${shortDate(source.occurred_at)}`
      : 'Cancels an earlier entry',
  };
}

function Badge({ children }) {
  return (
    <span className="mt-1.5 inline-block rounded-full border border-line px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-muted">
      {children}
    </span>
  );
}

function Action({ children, onClick, danger }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex-1 rounded-xl border py-2 text-[13.5px] font-semibold ${
        danger ? 'border-money-out text-money-out' : 'border-line'
      }`}
    >
      {children}
    </button>
  );
}

function EmptyMonth({ isCurrent }) {
  return (
    <div className="mt-10 px-2 text-center">
      <p className="text-muted">
        {isCurrent
          ? 'Nothing recorded this month yet. Sales and expenses appear here as you record them.'
          : 'Nothing was recorded in this month.'}
      </p>
    </div>
  );
}

/** Newest day first; rows within a day stay newest first. */
function groupByDay(rows) {
  const days = new Map();
  for (const tx of rows) {
    const key = dayKey(tx.occurred_at);
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(tx);
  }
  return [...days.entries()].sort((a, b) => b[0].localeCompare(a[0]));
}

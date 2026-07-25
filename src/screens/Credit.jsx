import { useState } from 'react';

import RepaymentSheet from '../features/repayment/RepaymentSheet.jsx';
import { shortDate } from '../lib/dates.js';
import { formatRand } from '../lib/money.js';

/**
 * Who owes what (ADR 001 D3, ADR 002 D6).
 *
 * Balances are derived from the transaction log every time this renders, never
 * stored — ADR 005 D4 lets any entry be edited, so a cached balance would go
 * stale the moment a sale's paid amount changed.
 *
 * "Owing since" is the date of the oldest debt still outstanding after
 * repayments have been applied oldest-first, so it moves forward as debts clear.
 */
export default function Credit({ data, onSaved }) {
  const [repaying, setRepaying] = useState(null);
  const { balances, owedCents } = data;

  if (balances.length === 0) {
    return (
      <div className="mt-10 px-2 text-center">
        <p className="text-muted">
          Nobody owes you anything. A sale where the customer pays less than the price will add
          them here.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="flex items-center justify-between rounded-2xl border border-line bg-card px-4 py-3.5">
        <span>Total owed to you</span>
        <b className="tabular text-lg text-money-out">{formatRand(owedCents)}</b>
      </div>

      <ul className="mt-3">
        {balances.map((balance) => (
          <li
            key={balance.customerId}
            className="mb-2 flex items-center justify-between rounded-2xl border border-line bg-card px-3.5 py-3"
          >
            <div className="min-w-0">
              <p className="truncate font-semibold">{balance.name}</p>
              <p className="text-[12.5px] text-muted">
                owing since {shortDate(balance.oldestUnpaidAt)}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <span className="tabular font-extrabold text-money-out">
                {formatRand(balance.balanceCents)}
              </span>
              <button
                type="button"
                onClick={() => setRepaying(balance.customerId)}
                className="rounded-xl bg-chip px-3.5 py-2 text-[13.5px] font-bold text-accent"
              >
                Repay
              </button>
            </div>
          </li>
        ))}
      </ul>

      <RepaymentSheet
        key={repaying ?? 'closed'}
        open={repaying !== null}
        balances={balances}
        preselectId={repaying}
        onCancel={() => setRepaying(null)}
        onSaved={(message) => {
          setRepaying(null);
          onSaved(message);
        }}
      />
    </>
  );
}

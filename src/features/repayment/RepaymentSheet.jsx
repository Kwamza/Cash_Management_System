import { useState } from 'react';

import { getRepository } from '../../data/repository.js';
import { formatRand, parseRandInput, toRand } from '../../lib/money.js';
import Sheet from '../../ui/Sheet.jsx';

/**
 * Recording a repayment (ADR 002 D6).
 *
 * The payment reduces the customer's overall balance, oldest debt first. The
 * allocation is not something the user chooses — it matches how the debt is
 * actually discussed ("he owes me R21"), and per-sale allocation would add
 * taps at the counter for precision nobody needs. FIFO is applied automatically
 * when balances are derived.
 *
 * Only customers who currently owe something are offered.
 */
export default function RepaymentSheet({ open, onCancel, onSaved, balances, preselectId }) {
  const [customerId, setCustomerId] = useState(preselectId ?? null);
  const [amountText, setAmountText] = useState('');
  const [saving, setSaving] = useState(false);

  const selected = balances.find((balance) => balance.customerId === customerId) ?? null;
  const amountCents = parseRandInput(amountText);
  const canSave = customerId !== null && amountCents !== null && amountCents > 0 && !saving;

  // Only what settles the debt is recorded; the rest is change across the
  // counter (ADR 002 D1). Shown here for the same reason the sale sheet shows
  // it — so the number the customer handed over is not silently altered.
  const changeCents =
    selected && amountCents !== null ? Math.max(0, amountCents - selected.balanceCents) : 0;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await getRepository().addTransaction({
        kind: 'repayment',
        paid_cents: amountCents,
        customer_id: customerId,
        description: `${selected.name} repaid`,
      });
      onSaved(`${selected.name} repaid ${formatRand(amountCents)}`);
    } catch (err) {
      onSaved(err.message);
      setSaving(false);
    }
  };

  if (balances.length === 0) {
    return (
      <Sheet open={open} onClose={onCancel} title="Repayment">
        <p className="pb-4 text-muted">Nobody owes you anything at the moment.</p>
        <button
          type="button"
          onClick={onCancel}
          className="w-full rounded-2xl border-[1.5px] border-line py-3.5 text-base font-bold"
        >
          Close
        </button>
      </Sheet>
    );
  }

  return (
    <Sheet open={open} onClose={onCancel} title="Repayment">
      <p className="mb-2 text-sm text-muted">Who is paying?</p>
      <div className="flex flex-wrap gap-2">
        {balances.map((balance) => (
          <button
            key={balance.customerId}
            type="button"
            onClick={() => setCustomerId(balance.customerId)}
            className={`rounded-full border-[1.5px] px-3.5 py-2 text-sm font-semibold ${
              customerId === balance.customerId
                ? 'border-accent bg-accent text-accent-ink'
                : 'border-line'
            }`}
          >
            {balance.name} · {formatRand(balance.balanceCents)}
          </button>
        ))}
      </div>

      <div className="mt-4 flex items-center justify-between">
        <label htmlFor="repay-amount" className="text-muted">
          Amount
        </label>
        <input
          id="repay-amount"
          type="text"
          inputMode="decimal"
          value={amountText}
          placeholder="R"
          onChange={(event) => setAmountText(event.target.value)}
          className="tabular w-32 rounded-xl border-[1.5px] border-accent bg-bg px-3 py-2 text-right text-xl font-bold"
        />
      </div>

      {changeCents > 0 ? (
        <div className="mt-2 flex items-center justify-between">
          <span className="text-muted">Change to give</span>
          <span className="tabular text-xl font-bold text-money-in">
            {formatRand(changeCents)}
          </span>
        </div>
      ) : null}

      {selected ? (
        <button
          type="button"
          onClick={() => setAmountText(String(toRand(selected.balanceCents)))}
          className="mt-2 w-full rounded-xl border-[1.5px] border-line py-2.5 text-sm font-semibold text-muted"
        >
          Paying it all — {formatRand(selected.balanceCents)}
        </button>
      ) : null}

      <div className="mt-4 flex gap-2.5">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 rounded-2xl border-[1.5px] border-line py-3.5 text-base font-bold"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={save}
          disabled={!canSave}
          className="flex-1 rounded-2xl bg-accent py-3.5 text-base font-bold text-accent-ink disabled:opacity-40"
        >
          Save
        </button>
      </div>
    </Sheet>
  );
}

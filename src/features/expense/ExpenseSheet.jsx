import { useState } from 'react';

import { getRepository } from '../../data/repository.js';
import { parseRandInput } from '../../lib/money.js';
import Sheet from '../../ui/Sheet.jsx';

/**
 * Recording an expense.
 *
 * Rare — ADR 002 measured about 1.8 a month against 5–16 sales a day — so this
 * is a plain form rather than anything optimised for speed. Free-text
 * description, because ADR 002 D3's reasoning against cataloguing products
 * applies here too: fixed categories would need deciding up front.
 */
export default function ExpenseSheet({ open, onCancel, onSaved }) {
  const [description, setDescription] = useState('');
  const [amountText, setAmountText] = useState('');
  const [saving, setSaving] = useState(false);

  const amountCents = parseRandInput(amountText);
  const canSave = amountCents !== null && amountCents > 0 && !saving;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await getRepository().addTransaction({
        kind: 'expense',
        paid_cents: amountCents,
        description,
      });
      onSaved('Expense saved');
    } catch (err) {
      onSaved(err.message);
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onClose={onCancel} title="New expense">
      <input
        type="text"
        value={description}
        placeholder="Description (e.g. Stock)"
        onChange={(event) => setDescription(event.target.value)}
        className="w-full rounded-xl border-[1.5px] border-line bg-bg px-3 py-2.5 text-base"
      />

      <div className="mt-3 flex items-center justify-between">
        <label htmlFor="expense-amount" className="text-muted">
          Amount
        </label>
        <input
          id="expense-amount"
          type="text"
          inputMode="decimal"
          value={amountText}
          placeholder="R"
          onChange={(event) => setAmountText(event.target.value)}
          className="tabular w-32 rounded-xl border-[1.5px] border-accent bg-bg px-3 py-2 text-right text-xl font-bold"
        />
      </div>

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

import { useState } from 'react';

import { owedOf } from '../../data/derive.js';
import { getRepository } from '../../data/repository.js';
import { formatRand, parseRandInput, toRand } from '../../lib/money.js';
import Sheet from '../../ui/Sheet.jsx';

/**
 * Editing an existing entry (ADR 005 D4 — the owner of a single-user personal
 * ledger may edit their own ledger).
 *
 * What can change is the amounts, the description, and the customer. What
 * cannot is the kind of thing the row is, who recorded it, or its reversal
 * linkage — the repository holds those steady regardless of what is sent.
 *
 * Rows inside a reversal pair never reach this sheet: the Ledger does not offer
 * Edit on them (ADR 007 D1).
 */
export default function EditSheet({ open, transaction, customers, onCancel, onSaved }) {
  if (!transaction) return null;
  return (
    <Sheet open={open} onClose={onCancel} title="Edit entry">
      <EditForm
        key={transaction.id}
        transaction={transaction}
        customers={customers}
        onCancel={onCancel}
        onSaved={onSaved}
      />
    </Sheet>
  );
}

function EditForm({ transaction, customers, onCancel, onSaved }) {
  const isSale = transaction.kind === 'sale';
  const [description, setDescription] = useState(transaction.description);
  const [priceText, setPriceText] = useState(
    transaction.price_cents === null ? '' : String(toRand(transaction.price_cents)),
  );
  const [paidText, setPaidText] = useState(String(toRand(transaction.paid_cents)));
  const [customerId, setCustomerId] = useState(transaction.customer_id);
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);

  const paidCents = parseRandInput(paidText);
  const priceCents = isSale ? parseRandInput(priceText) : null;

  const amountsValid =
    paidCents !== null && paidCents >= 0 && (!isSale || (priceCents !== null && priceCents > 0));
  const owedCents = isSale && amountsValid ? owedOf(priceCents, paidCents) : 0;
  // Shown for the same reason the sale confirm sheet shows it: only the money
  // kept is recorded (ADR 002 D1), and a figure that changes on save without
  // explanation reads as the app ignoring what was typed.
  const changeCents = isSale && amountsValid ? Math.max(0, paidCents - priceCents) : 0;
  const chosenName = newName.trim();
  const canSave =
    amountsValid && (owedCents === 0 || Boolean(chosenName || customerId)) && !saving;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const repo = getRepository();
      const patch = { description, paid_cents: paidCents };
      if (isSale) {
        patch.price_cents = priceCents;
        patch.customer_id =
          owedCents > 0
            ? chosenName
              ? (await repo.findOrCreateCustomer(chosenName)).id
              : customerId
            : null;
      }
      await repo.updateTransaction(transaction.id, patch);
      onSaved('Entry updated');
    } catch (err) {
      onSaved(err.message);
      setSaving(false);
    }
  };

  return (
    <>
      <input
        type="text"
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        className="w-full rounded-xl border-[1.5px] border-line bg-bg px-3 py-2.5 text-base"
      />

      {isSale ? (
        <Field label="Price">
          <AmountInput value={priceText} onChange={setPriceText} valid={priceCents !== null} />
        </Field>
      ) : null}

      <Field label={isSale ? 'Paid' : 'Amount'}>
        <AmountInput value={paidText} onChange={setPaidText} valid={paidCents !== null} />
      </Field>

      {isSale ? (
        <>
          <div className="my-1.5 border-t border-line" />
          {changeCents > 0 ? (
            <Field label="Change to give">
              <span className="tabular text-xl font-bold text-money-in">
                {formatRand(changeCents)}
              </span>
            </Field>
          ) : (
            <Field label="Owed">
              <span className="tabular text-xl font-bold text-money-out">
                {formatRand(owedCents)}
              </span>
            </Field>
          )}
        </>
      ) : null}

      {owedCents > 0 ? (
        <div className="mt-1">
          <p className="mb-2 text-sm text-muted">
            Who owes the <b className="text-ink">{formatRand(owedCents)}</b>? (required)
          </p>
          <div className="flex flex-wrap gap-2">
            {customers.map((customer) => (
              <button
                key={customer.id}
                type="button"
                onClick={() => {
                  setCustomerId(customer.id);
                  setNewName('');
                }}
                className={`rounded-full border-[1.5px] px-3.5 py-2 text-sm font-semibold ${
                  customerId === customer.id && !chosenName
                    ? 'border-accent bg-accent text-accent-ink'
                    : 'border-line'
                }`}
              >
                {customer.name}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={newName}
            placeholder="＋ New customer name"
            onChange={(event) => {
              setNewName(event.target.value);
              setCustomerId(null);
            }}
            className="mt-2.5 w-full rounded-xl border-[1.5px] border-dashed border-line bg-transparent px-3 py-2.5 text-base"
          />
        </div>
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
    </>
  );
}

function Field({ label, children }) {
  return (
    <div className="mt-2 flex items-center justify-between py-1.5">
      <span className="text-muted">{label}</span>
      {children}
    </div>
  );
}

function AmountInput({ value, onChange, valid }) {
  return (
    <input
      type="text"
      inputMode="decimal"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onFocus={(event) => event.target.select()}
      className={`tabular w-32 rounded-xl border-[1.5px] bg-bg px-3 py-2 text-right text-xl font-bold ${
        valid ? 'border-accent' : 'border-money-out'
      }`}
    />
  );
}

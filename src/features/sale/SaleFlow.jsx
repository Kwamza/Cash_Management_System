import { useState } from 'react';

import { owedOf } from '../../data/derive.js';
import { getRepository } from '../../data/repository.js';
import { formatRand, parseRandInput, toCents, toRand } from '../../lib/money.js';
import Sheet from '../../ui/Sheet.jsx';

/**
 * Recording a sale — the action ADR 002 measured at 82% of all activity.
 *
 * One sheet, three steps. ADR 006 D3 specifies that choosing "Other amount"
 * *replaces the sheet in place* rather than stacking a second one, so the
 * sheet stays put and only its contents change:
 *
 *   amount  → preset tap, or "Other amount"
 *   keypad  → whole-Rand entry for non-preset amounts
 *   confirm → the only place Paid is entered (ADR 002 D4)
 *
 * Each step is a separate component, so moving between them mounts fresh state
 * with no reset code. A routine sale is Sale → R15 → Save.
 *
 * The caller remounts this with a fresh `key` on every open, so the flow always
 * starts at the amount step. Resetting from an effect on `active` instead would
 * miss the case where a close and a reopen land in the same render — the prop
 * never changes, the effect never fires, and the sheet reopens on whatever step
 * it was left on.
 */
export default function SaleFlow({ active, onCancel, presetCents, customers, onSaved }) {
  const [step, setStep] = useState('amount');
  const [priceCents, setPriceCents] = useState(null);

  const chooseAmount = (cents) => {
    setPriceCents(cents);
    setStep('confirm');
  };

  return (
    <Sheet open={active} onClose={onCancel} title={step === 'keypad' ? 'Sale — other amount' : 'New sale'}>
      {step === 'amount' ? (
        <AmountStep presetCents={presetCents} onPick={chooseAmount} onOther={() => setStep('keypad')} />
      ) : null}

      {step === 'keypad' ? <KeypadStep onBack={() => setStep('amount')} onDone={chooseAmount} /> : null}

      {step === 'confirm' && priceCents !== null ? (
        <ConfirmStep
          priceCents={priceCents}
          customers={customers}
          onCancel={onCancel}
          onSaved={onSaved}
        />
      ) : null}
    </Sheet>
  );
}

function AmountStep({ presetCents, onPick, onOther }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        {presetCents.map((cents) => (
          <button
            key={cents}
            type="button"
            onClick={() => onPick(cents)}
            className="rounded-2xl bg-accent py-6 text-3xl font-extrabold tracking-tight text-accent-ink active:brightness-90"
          >
            {formatRand(cents)}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={onOther}
        className="mt-3 w-full rounded-xl border-[1.5px] border-line py-3.5 text-base font-semibold"
      >
        Other amount
      </button>
    </>
  );
}

/**
 * Whole-Rand entry for non-preset amounts (ADR 004 D4 — a keypad, deliberately
 * not a quantity stepper). Every amount in the archive is a whole number of
 * Rand; fractions only ever arise as a *paid* amount, which is entered on the
 * confirm step instead.
 */
function KeypadStep({ onBack, onDone }) {
  const [rand, setRand] = useState(0);
  const press = (digit) => setRand((current) => (current < 100000 ? current * 10 + digit : current));

  return (
    <>
      <p className="tabular py-2 text-center text-4xl font-extrabold">R{rand}</p>
      <div className="grid grid-cols-3 gap-2.5">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => (
          <Key key={digit} onClick={() => press(digit)}>
            {digit}
          </Key>
        ))}
        <Key onClick={() => setRand((current) => Math.floor(current / 10))}>⌫</Key>
        <Key onClick={() => press(0)}>0</Key>
        <Key
          disabled={rand <= 0}
          onClick={() => onDone(toCents(rand))}
          className="bg-accent text-accent-ink"
        >
          OK
        </Key>
      </div>
      <button
        type="button"
        onClick={onBack}
        className="mt-3 w-full rounded-xl border-[1.5px] border-line py-3 text-sm font-semibold text-muted"
      >
        Back to presets
      </button>
    </>
  );
}

function Key({ children, onClick, disabled, className = '' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`rounded-2xl border border-line bg-bg py-4 text-2xl font-semibold disabled:opacity-40 ${className}`}
    >
      {children}
    </button>
  );
}

/**
 * The confirm step (ADR 002 D4).
 *
 * Not a speed bump — it is the input surface for the paid amount, which is what
 * makes a partial payment a first-class case (ADR 002 D1). Paid defaults to the
 * full price, so the common path stays a single extra tap.
 */
function ConfirmStep({ priceCents, customers, onCancel, onSaved }) {
  const [paidText, setPaidText] = useState(() => String(toRand(priceCents)));
  const [customerId, setCustomerId] = useState(null);
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);

  const paidCents = parseRandInput(paidText);
  const valid = paidCents !== null && paidCents >= 0;
  const owedCents = valid ? owedOf(priceCents, paidCents) : 0;
  const changeCents = valid ? Math.max(0, paidCents - priceCents) : 0;

  const chosenName = newName.trim();
  // ADR 002 D5 — debt with no name attached is not collectable.
  const canSave = valid && (owedCents === 0 || Boolean(chosenName || customerId)) && !saving;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const repo = getRepository();
      let resolvedId = null;
      if (owedCents > 0) {
        resolvedId = chosenName ? (await repo.findOrCreateCustomer(chosenName)).id : customerId;
      }
      await repo.addTransaction({
        kind: 'sale',
        price_cents: priceCents,
        paid_cents: paidCents,
        customer_id: resolvedId,
      });

      const who = chosenName || customers.find((c) => c.id === resolvedId)?.name;
      onSaved(owedCents > 0 ? `Saved — ${who} owes ${formatRand(owedCents)}` : 'Sale saved');
    } catch (err) {
      onSaved(err.message);
      setSaving(false);
    }
  };

  return (
    <>
      <div className="flex items-center justify-between py-2.5">
        <span className="text-muted">Price</span>
        <span className="tabular text-xl font-bold">{formatRand(priceCents)}</span>
      </div>

      <div className="flex items-center justify-between py-2.5">
        <label htmlFor="paid" className="text-muted">
          Paid
        </label>
        <input
          id="paid"
          type="text"
          inputMode="decimal"
          value={paidText}
          onChange={(event) => setPaidText(event.target.value)}
          onFocus={(event) => event.target.select()}
          className={`tabular w-32 rounded-xl border-[1.5px] bg-bg px-3 py-2 text-right text-xl font-bold ${
            valid ? 'border-accent' : 'border-money-out'
          }`}
        />
      </div>

      <div className="my-1.5 border-t border-line" />

      {changeCents > 0 ? (
        <div className="flex items-center justify-between py-2.5">
          <span className="text-muted">Change to give</span>
          <span className="tabular text-xl font-bold text-money-in">{formatRand(changeCents)}</span>
        </div>
      ) : (
        <div className="flex items-center justify-between py-2.5">
          <span className="text-muted">Owed</span>
          <span className="tabular text-xl font-bold text-money-out">{formatRand(owedCents)}</span>
        </div>
      )}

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

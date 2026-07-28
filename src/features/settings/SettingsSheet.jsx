import { useState } from 'react';

import { MAX_NAME_LENGTH, PRESET_COUNT } from '../../data/rows.js';
import { getRepository } from '../../data/repository.js';
import { parseRandInput, toRand } from '../../lib/money.js';
import { MAX_PIN_LENGTH, MIN_PIN_LENGTH, hashPin, isValidPin } from '../../lib/pin.js';
import Sheet from '../../ui/Sheet.jsx';

/**
 * Settings: the preset amounts (ADR 004 D3) and the app lock (ADR 010).
 *
 * The presets are fixed on purpose and changed only deliberately — prices move
 * maybe once a year, and stable button positions are worth real money at 5–16
 * sales a day. So this is a plain form behind a gear rather than anything the
 * thumb can reach by accident. The PIN is here for the same reason: set once,
 * changed almost never.
 *
 * The four fields are **numbered slots, not a list**. Slot 1 is always the first
 * button in the sale sheet, so the order typed here is the order on screen and
 * nothing is sorted on save.
 */
export default function SettingsSheet({
  open,
  presetCents,
  ownerName,
  hasPin,
  onCancel,
  onSaved,
}) {
  // The PIN flow takes over the whole sheet rather than expanding inside it —
  // the same reason the sale flow uses steps: a sheet that grows a second form
  // underneath the first is a sheet you have to scroll mid-task.
  const [view, setView] = useState('main');

  const close = () => {
    setView('main');
    onCancel();
  };

  return (
    <Sheet
      open={open}
      onClose={close}
      title={view === 'pin' ? 'App lock' : 'Settings'}
    >
      {view === 'pin' ? (
        <PinForm onBack={() => setView('main')} onSaved={onSaved} />
      ) : (
        <MainForm
          presetCents={presetCents}
          ownerName={ownerName}
          hasPin={hasPin}
          onCancel={close}
          onSaved={onSaved}
          onEditPin={() => setView('pin')}
        />
      )}
    </Sheet>
  );
}

function MainForm({ presetCents, ownerName, hasPin, onCancel, onSaved, onEditPin }) {
  const [text, setText] = useState(() => presetCents.map((cents) => String(toRand(cents))));
  const [name, setName] = useState(ownerName ?? '');
  const [saving, setSaving] = useState(false);

  const amounts = text.map(parseRandInput);
  const invalid = amounts.map((cents) => cents === null || cents <= 0);
  const nameInvalid = name.trim().length === 0;
  const canSave = !invalid.some(Boolean) && !nameInvalid && !saving;

  const setSlot = (index, value) =>
    setText((current) => current.map((existing, i) => (i === index ? value : existing)));

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      // One write, so a change to either lands or neither does — and one toast,
      // because two in a row would queue and the second would look like a
      // second save.
      await getRepository().saveSettings({ preset_cents: amounts, owner_name: name });
      onSaved('Settings saved');
    } catch (err) {
      onSaved(err.message);
      setSaving(false);
    }
  };

  const removePin = async () => {
    try {
      await getRepository().saveSettings({ pin_hash: null, pin_salt: null });
      onSaved('App lock turned off');
    } catch (err) {
      onSaved(err.message);
    }
  };

  return (
    <>
      <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">Your name</h3>
      <input
        id="owner-name"
        type="text"
        maxLength={MAX_NAME_LENGTH}
        value={name}
        placeholder="Your name"
        onChange={(event) => setName(event.target.value)}
        aria-label="Your name"
        aria-invalid={nameInvalid || undefined}
        className={`mb-4 w-full rounded-xl border-[1.5px] bg-bg px-3 py-2 text-lg font-semibold ${
          nameInvalid ? 'border-money-out' : 'border-accent'
        }`}
      />

      <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">Preset amounts</h3>
      <p className="mb-3 text-[13px] leading-relaxed text-muted">
        The four buttons offered when you record a sale. They keep their positions, so changing one
        here changes that button only.
      </p>

      <div className="flex flex-col gap-2">
        {Array.from({ length: PRESET_COUNT }, (_, index) => (
          <div key={index} className="flex items-center justify-between">
            <label htmlFor={`preset-${index}`} className="text-muted">
              Button {index + 1}
            </label>
            <input
              id={`preset-${index}`}
              type="text"
              inputMode="decimal"
              value={text[index]}
              placeholder="R"
              onChange={(event) => setSlot(index, event.target.value)}
              aria-invalid={invalid[index] || undefined}
              className={`tabular w-32 rounded-xl border-[1.5px] bg-bg px-3 py-2 text-right text-xl font-bold ${
                invalid[index] ? 'border-money-out' : 'border-accent'
              }`}
            />
          </div>
        ))}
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

      <div className="mt-5 border-t border-line pt-4">
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">App lock</h3>
        <p className="mb-3 text-[13px] leading-relaxed text-muted">
          {hasPin
            ? 'A PIN is required to open the app.'
            : 'Ask for a PIN before showing your records. Useful if the phone is handled at the counter.'}
        </p>

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={onEditPin}
            className="flex-1 rounded-2xl border-[1.5px] border-accent py-3 text-sm font-bold text-accent"
          >
            {hasPin ? 'Change PIN' : 'Set a PIN'}
          </button>
          {hasPin ? (
            <button
              type="button"
              onClick={removePin}
              className="flex-1 rounded-2xl border-[1.5px] border-line py-3 text-sm font-bold text-muted"
            >
              Turn off
            </button>
          ) : null}
        </div>
      </div>
    </>
  );
}

/**
 * Setting or replacing the PIN.
 *
 * The current PIN is not asked for, on either path. Anyone reaching this screen
 * has already got past the lock — and someone who did that can read the whole
 * ledger anyway, which is worse than changing the PIN. Asking again would be
 * friction that protects nothing.
 */
function PinForm({ onBack, onSaved }) {
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [saving, setSaving] = useState(false);

  const digitsOnly = (value) => value.replace(/\D/g, '').slice(0, MAX_PIN_LENGTH);
  const tooShort = pin.length > 0 && !isValidPin(pin);
  const mismatch = again.length > 0 && again !== pin;
  const canSave = isValidPin(pin) && again === pin && !saving;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const { hash, salt } = await hashPin(pin);
      await getRepository().saveSettings({ pin_hash: hash, pin_salt: salt });
      onSaved('App lock is on');
    } catch (err) {
      onSaved(err.message);
      setSaving(false);
    }
  };

  return (
    <>
      {/*
        The warning comes first, before the fields, because it is the one thing
        that cannot be undone afterwards. Under ADR 005 D1 the phone is the only
        copy and the hash is one-way, so there is no reset link to fall back on
        — the honest thing is to say so before the PIN is chosen, not after.
      */}
      <p className="mb-3 rounded-xl border border-money-out/40 px-3 py-2.5 text-[13px] leading-relaxed text-muted">
        <b className="text-money-out">There is no way to recover a forgotten PIN.</b> Your records
        are only on this phone, so the only way back in would be to erase them. Keep a backup, and
        pick something you will not forget.
      </p>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <label htmlFor="pin-new" className="text-muted">
            New PIN
          </label>
          <input
            id="pin-new"
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            value={pin}
            onChange={(event) => setPin(digitsOnly(event.target.value))}
            aria-invalid={tooShort || undefined}
            className={`tabular w-32 rounded-xl border-[1.5px] bg-bg px-3 py-2 text-right text-xl font-bold ${
              tooShort ? 'border-money-out' : 'border-accent'
            }`}
          />
        </div>

        <div className="flex items-center justify-between">
          <label htmlFor="pin-again" className="text-muted">
            Again
          </label>
          <input
            id="pin-again"
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            value={again}
            onChange={(event) => setAgain(digitsOnly(event.target.value))}
            aria-invalid={mismatch || undefined}
            className={`tabular w-32 rounded-xl border-[1.5px] bg-bg px-3 py-2 text-right text-xl font-bold ${
              mismatch ? 'border-money-out' : 'border-accent'
            }`}
          />
        </div>
      </div>

      <p className="mt-2 text-[12px] text-muted">
        {mismatch
          ? 'The two PINs do not match.'
          : `${MIN_PIN_LENGTH} to ${MAX_PIN_LENGTH} digits.`}
      </p>

      <div className="mt-4 flex gap-2.5">
        <button
          type="button"
          onClick={onBack}
          className="flex-1 rounded-2xl border-[1.5px] border-line py-3.5 text-base font-bold"
        >
          Back
        </button>
        <button
          type="button"
          onClick={save}
          disabled={!canSave}
          className="flex-1 rounded-2xl bg-accent py-3.5 text-base font-bold text-accent-ink disabled:opacity-40"
        >
          {saving ? 'Saving…' : 'Turn on'}
        </button>
      </div>
    </>
  );
}

import { useState } from 'react';

import { PRESET_COUNT } from '../../data/rows.js';
import { getRepository } from '../../data/repository.js';
import { parseRandInput, toRand } from '../../lib/money.js';
import Sheet from '../../ui/Sheet.jsx';

/**
 * Editing the four preset amounts (ADR 004 D3).
 *
 * The values are fixed on purpose and changed only deliberately — prices move
 * maybe once a year, and stable button positions are worth real money at 5–16
 * sales a day. So this is a plain form behind a gear rather than anything the
 * thumb can reach by accident.
 *
 * The four fields are **numbered slots, not a list**. Slot 1 is always the first
 * button in the sale sheet, so the order typed here is the order on screen and
 * nothing is sorted on save.
 */
export default function SettingsSheet({ open, presetCents, onCancel, onSaved }) {
  const [text, setText] = useState(() => presetCents.map((cents) => String(toRand(cents))));
  const [saving, setSaving] = useState(false);

  const amounts = text.map(parseRandInput);
  const invalid = amounts.map((cents) => cents === null || cents <= 0);
  const canSave = !invalid.some(Boolean) && !saving;

  const setSlot = (index, value) =>
    setText((current) => current.map((existing, i) => (i === index ? value : existing)));

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await getRepository().saveSettings({ preset_cents: amounts });
      onSaved('Preset amounts saved');
    } catch (err) {
      onSaved(err.message);
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onClose={onCancel} title="Preset amounts">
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
    </Sheet>
  );
}

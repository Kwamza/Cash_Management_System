import { useState } from 'react';

import { MAX_NAME_LENGTH } from '../data/rows.js';
import { getRepository } from '../data/repository.js';

/**
 * First run: who is this?
 *
 * The only question the app ever asks before showing anything, and it is asked
 * once. Everything else about setup has a sensible default — the presets are
 * the four amounts ADR 004 D3 measured, the lock is off, the ledger is empty —
 * so there is no wizard to build. Just a name, so the header greets a person
 * rather than a hard-coded string.
 *
 * No skip. A greeting with a blank in it is worse than the question, and the
 * name is changeable in Settings afterwards, so getting it wrong costs nothing.
 */
export default function WelcomeScreen({ onDone }) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const canSave = name.trim().length > 0 && !saving;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      // Trimming and length are enforced in `validateSettingsPatch`, not here,
      // so the settings screen cannot disagree with this one.
      await getRepository().saveSettings({ owner_name: name });
      await onDone();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-[430px] flex-col justify-center px-4 pb-10">
      <div className="mb-7">
        <p className="text-4xl">👋</p>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">Welcome</h1>
        <p className="mt-1.5 text-[15px] leading-relaxed text-muted">
          This is where your shop&rsquo;s sales, expenses and customer credit live. What should it
          call you?
        </p>
      </div>

      <label htmlFor="owner-name" className="mb-1.5 text-sm font-semibold">
        Your name
      </label>
      <input
        id="owner-name"
        type="text"
        autoComplete="given-name"
        autoFocus
        maxLength={MAX_NAME_LENGTH}
        value={name}
        placeholder="Kwamza"
        onChange={(event) => {
          setName(event.target.value);
          setError(null);
        }}
        // Enter submits, so the phone keyboard's go key finishes the job
        // without reaching for a button.
        onKeyDown={(event) => event.key === 'Enter' && save()}
        aria-invalid={error ? true : undefined}
        className={`w-full rounded-2xl border-[1.5px] bg-bg px-4 py-3.5 text-xl font-semibold ${
          error ? 'border-money-out' : 'border-accent'
        }`}
      />

      <p className="mt-2 min-h-5 text-[12px] text-muted">
        {error ?? 'You can change this later in Settings.'}
      </p>

      <button
        type="button"
        onClick={save}
        disabled={!canSave}
        className="mt-4 w-full rounded-2xl bg-accent py-3.5 text-base font-bold text-accent-ink disabled:opacity-40"
      >
        {saving ? 'Saving…' : 'Get started'}
      </button>
    </div>
  );
}

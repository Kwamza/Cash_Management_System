import { useState } from 'react';

import { MAX_PIN_LENGTH, MIN_PIN_LENGTH, verifyPin } from '../lib/pin.js';
import Key from './Key.jsx';

/**
 * The PIN gate (ADR 010).
 *
 * Deliberately the same keypad the sale flow uses (ADR 004 D4) rather than a
 * text field: it is the input surface the owner already knows, it needs no
 * on-screen keyboard, and it works one-handed at a counter — which is the
 * situation this whole app is designed around.
 *
 * Nothing about the ledger appears here. Not the month's takings, not who owes
 * what, not even whether there are any records at all — a lock screen that
 * leaks the figure it is protecting is decoration.
 */
export default function LockScreen({ pinHash, pinSalt, onUnlock }) {
  const [pin, setPin] = useState('');
  const [checking, setChecking] = useState(false);
  const [wrong, setWrong] = useState(false);

  const press = (digit) => {
    if (checking || pin.length >= MAX_PIN_LENGTH) return;
    setWrong(false);
    setPin((current) => current + digit);
  };

  const submit = async () => {
    if (checking || pin.length < MIN_PIN_LENGTH) return;
    setChecking(true);

    // PBKDF2 is deliberately slow (lib/pin.js), so this is a real wait on a
    // phone — hence the disabled state rather than letting a second tap queue
    // up behind the first.
    const ok = await verifyPin(pin, pinHash, pinSalt);

    if (ok) {
      onUnlock();
      return;
    }

    /*
     * Wrong PIN clears the entry and says so, and that is all it does. No
     * lockout after N attempts: the only person who will ever hit that is the
     * owner mistyping, and locking them out of their own ledger — which has no
     * recovery path, since the hash is one-way and the data is local — would be
     * a far worse outcome than the guessing it would prevent. The Android app
     * lock in front of this is where attempt-limiting belongs.
     */
    setPin('');
    setWrong(true);
    setChecking(false);
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-[430px] flex-col justify-center px-4 pb-10">
      <div className="mb-8 text-center">
        <p className="text-4xl">🔒</p>
        <h1 className="mt-2 text-xl font-semibold tracking-tight">Cash Management</h1>
        <p className="mt-1 text-sm text-muted">
          {wrong ? 'That PIN was not right. Try again.' : 'Enter your PIN'}
        </p>
      </div>

      {/* Dots, not digits: the PIN must not be readable over a shoulder. */}
      <div className="mb-8 flex justify-center gap-3" aria-label={`${pin.length} digits entered`}>
        {Array.from({ length: MAX_PIN_LENGTH }, (_, i) => (
          <span
            key={i}
            className={`h-3 w-3 rounded-full ${
              i < pin.length ? 'bg-accent' : 'border border-line bg-transparent'
            } ${wrong ? 'opacity-40' : ''}`}
          />
        ))}
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => (
          <Key key={digit} onClick={() => press(String(digit))}>
            {digit}
          </Key>
        ))}
        <Key onClick={() => setPin((current) => current.slice(0, -1))} disabled={checking}>
          ⌫
        </Key>
        <Key onClick={() => press('0')}>0</Key>
        <Key
          onClick={submit}
          disabled={checking || pin.length < MIN_PIN_LENGTH}
          className="bg-accent text-accent-ink"
        >
          {checking ? '…' : 'OK'}
        </Key>
      </div>
    </div>
  );
}

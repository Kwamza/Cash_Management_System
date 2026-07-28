import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MAX_PIN_LENGTH, MIN_PIN_LENGTH, hashPin, isValidPin, verifyPin } from '../src/lib/pin.js';

/**
 * The lock (ADR 010).
 *
 * WebCrypto is the same implementation in Node as in the phone's WebView, so
 * everything here is the real derivation rather than a stand-in. PBKDF2 at 200k
 * iterations is deliberately slow, which is why this file has few cases and
 * each one earns its place.
 */

describe('what counts as a PIN', () => {
  it('accepts digits within the allowed length', () => {
    assert.equal(isValidPin('1234'), true);
    assert.equal(isValidPin('12345678'), true);
  });

  it('refuses anything the lock screen keypad could not enter', () => {
    // The keypad offers 0–9 and nothing else, so a stored PIN containing
    // anything else would lock the ledger with no way back in.
    assert.equal(isValidPin('12a4'), false);
    assert.equal(isValidPin('12 4'), false);
    assert.equal(isValidPin(''), false);
    assert.equal(isValidPin(1234), false);
  });

  it('refuses lengths outside the range the settings screen advertises', () => {
    assert.equal(isValidPin('1'.repeat(MIN_PIN_LENGTH - 1)), false);
    assert.equal(isValidPin('1'.repeat(MAX_PIN_LENGTH + 1)), false);
  });
});

describe('storing a PIN', () => {
  it('round-trips the PIN that was set', async () => {
    const { hash, salt } = await hashPin('4821');

    assert.equal(await verifyPin('4821', hash, salt), true);
  });

  it('rejects a wrong PIN, including a prefix of the right one', async () => {
    const { hash, salt } = await hashPin('4821');

    assert.equal(await verifyPin('4822', hash, salt), false);
    assert.equal(await verifyPin('482', hash, salt), false);
    assert.equal(await verifyPin('48210', hash, salt), false);
  });

  it('salts, so the same PIN twice does not store the same hash', async () => {
    // Otherwise the stored value would say "this is a common PIN" to anyone who
    // has seen the hash of one before.
    const a = await hashPin('1234');
    const b = await hashPin('1234');

    assert.notEqual(a.salt, b.salt);
    assert.notEqual(a.hash, b.hash);
    // Both still open with the PIN they were made from.
    assert.equal(await verifyPin('1234', a.hash, a.salt), true);
    assert.equal(await verifyPin('1234', b.hash, b.salt), true);
  });

  it('stores hex, so the settings row stays plain JSON', async () => {
    const { hash, salt } = await hashPin('9999');

    assert.match(hash, /^[0-9a-f]{64}$/);
    assert.match(salt, /^[0-9a-f]{32}$/);
  });
});

describe('when no PIN has been set', () => {
  it('answers false rather than throwing', async () => {
    // A settings row written before ADR 010 has no pin fields at all, and
    // dexieRepository returns stored rows as-is without merging new defaults.
    // "Absent" has to be an ordinary answer, not a crash on launch.
    assert.equal(await verifyPin('1234', null, null), false);
    assert.equal(await verifyPin('1234', undefined, undefined), false);
  });

  it('does not treat an empty entry as a match', async () => {
    const { hash, salt } = await hashPin('1234');

    assert.equal(await verifyPin('', hash, salt), false);
  });
});

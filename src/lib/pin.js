/**
 * The PIN that guards the ledger (ADR 010).
 *
 * What this is for: the phone is handled at a counter, gets passed around, and
 * sits face-up while the shop is busy. This stops someone picking it up and
 * reading what the shop takes and who owes what.
 *
 * What it is *not*: protection against someone who takes the phone away and
 * goes after the database file. A PIN has at most a million possibilities, and
 * the stored hash sits in the same IndexedDB as the ledger it protects — anyone
 * who can read one can read the other and grind the PIN offline. That is not a
 * fixable property of a numeric PIN; it is the reason the app lock on the
 * Android package (which ADR 010 exists to enable) sits *in front* of this
 * rather than being replaced by it.
 *
 * PBKDF2 anyway, rather than a bare SHA-256, because it costs five lines and
 * turns "instant" into "slow enough to be annoying" for that offline grind. The
 * iteration count is the honest knob: 200k takes a beat on a mid-range phone,
 * which is tolerable once per unlock and unpleasant a million times over.
 *
 * WebCrypto is used directly and is available in every target — the Android
 * WebView, mobile Chrome, and Node, which is what lets this be tested.
 */

/** Deliberately slow. See the note above about what that does and does not buy. */
const ITERATIONS = 200_000;

/** 128 bits, the usual floor for a salt that only has to be unique. */
const SALT_BYTES = 16;

/** SHA-256's natural output; no reason to truncate it. */
const KEY_BITS = 256;

/** 4 is the phone-lock convention; more is allowed, and strictly better here. */
export const MIN_PIN_LENGTH = 4;
export const MAX_PIN_LENGTH = 8;

const encoder = new TextEncoder();

const toHex = (buffer) =>
  [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

const fromHex = (hex) =>
  new Uint8Array(hex.match(/.{1,2}/g)?.map((pair) => Number.parseInt(pair, 16)) ?? []);

/**
 * Is this something we are willing to store as a PIN at all?
 *
 * Digits only, so the lock screen's keypad can enter every PIN that exists —
 * a PIN that cannot be typed on the phone is a locked-out ledger with no
 * recovery (see `verifyPin`).
 */
export function isValidPin(pin) {
  return (
    typeof pin === 'string' &&
    pin.length >= MIN_PIN_LENGTH &&
    pin.length <= MAX_PIN_LENGTH &&
    /^\d+$/.test(pin)
  );
}

/**
 * Derive the stored form of a PIN.
 *
 * @param {string} pin
 * @param {string} [saltHex] reuse an existing salt when checking; omit to set
 * @returns {Promise<{hash: string, salt: string}>} both hex, both storable as-is
 */
export async function hashPin(pin, saltHex) {
  const salt = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(SALT_BYTES));

  const key = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, [
    'deriveBits',
  ]);

  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    key,
    KEY_BITS,
  );

  return { hash: toHex(bits), salt: toHex(salt) };
}

/**
 * Check an entered PIN against what was stored.
 *
 * Returns false rather than throwing when no PIN is set. A settings row written
 * before ADR 010 has no `pin_hash` field at all, and `dexieRepository`'s
 * `settingsRow` returns stored rows as-is without merging in newer defaults —
 * so "absent" has to be an ordinary answer here, not an error.
 *
 * There is no recovery path and there cannot be one: the hash is one-way and
 * the ledger is local, so a forgotten PIN means clearing app data, which
 * destroys the records. The settings screen has to say so before setting one.
 */
export async function verifyPin(pin, storedHash, storedSalt) {
  if (!storedHash || !storedSalt || typeof pin !== 'string' || pin.length === 0) return false;

  const { hash } = await hashPin(pin, storedSalt);
  return timingSafeEqual(hash, storedHash);
}

/**
 * Compare without leaking where the first difference is.
 *
 * Barely matters against someone holding the phone and tapping a keypad — but
 * it is two lines, and `a === b` on a secret is the kind of thing that gets
 * copied into somewhere it does matter.
 */
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;

  let difference = 0;
  for (let i = 0; i < a.length; i += 1) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

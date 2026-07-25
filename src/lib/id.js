/**
 * Client-generated UUIDs on every row (ADR 005 D6).
 *
 * These cost nothing now and are what would let rows be pushed to Postgres
 * as-is, with no ID remapping and idempotent retries, if Supabase is ever
 * added.
 */

/**
 * `crypto.randomUUID` is only exposed in a secure context. Loading the dev
 * server on a phone over the LAN (`npm run dev:phone` -> http://192.168.x.x)
 * is *not* a secure context, so it would be undefined exactly when testing on
 * the device. `crypto.getRandomValues` is available either way.
 *
 * @returns {string} RFC 4122 v4 UUID
 */
export function newId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant 10x

  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0'));
  return (
    hex.slice(0, 4).join('') +
    '-' +
    hex.slice(4, 6).join('') +
    '-' +
    hex.slice(6, 8).join('') +
    '-' +
    hex.slice(8, 10).join('') +
    '-' +
    hex.slice(10, 16).join('')
  );
}

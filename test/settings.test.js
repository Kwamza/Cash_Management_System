import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_SETTINGS, PRESET_COUNT, normalisePresets, validateSettingsPatch } from '../src/data/rows.js';

/**
 * The preset amounts (ADR 004 D3).
 *
 * Four buttons in fixed positions, editable only deliberately through the
 * settings sheet. These pin what "valid" means; the round-trip through storage
 * is in the shared repository contract, so it is checked on both engines.
 */

describe('normalisePresets (ADR 004 D3)', () => {
  it('accepts four positive amounts and keeps them in the order given', () => {
    // Order is the whole point: slot 1 is always the first button, so an
    // ascending sort would move buttons under the thumb between saves.
    assert.deepEqual(normalisePresets([6000, 1500, 4500, 3000]), [6000, 1500, 4500, 3000]);
  });

  it('accepts the shipped defaults unchanged', () => {
    assert.deepEqual(normalisePresets([...DEFAULT_SETTINGS.preset_cents]), [1500, 3000, 4500, 6000]);
  });

  it('refuses anything other than four', () => {
    assert.throws(() => normalisePresets([1500, 3000, 4500]), /exactly 4/);
    assert.throws(() => normalisePresets([1500, 3000, 4500, 6000, 7500]), /exactly 4/);
    assert.throws(() => normalisePresets([]), /exactly 4/);
    assert.throws(() => normalisePresets(null), /exactly 4/);
  });

  it('refuses a zero or negative button', () => {
    assert.throws(() => normalisePresets([1500, 0, 4500, 6000]), /more than R0/);
    assert.throws(() => normalisePresets([1500, -500, 4500, 6000]), /more than R0/);
  });

  it('refuses Rand where cents are expected', () => {
    // 15 would be fifteen cents, not R15 — the ADR 003 D4 boundary is integer
    // cents everywhere below the display layer.
    assert.throws(() => normalisePresets([15.5, 3000, 4500, 6000]), /integer cents/);
  });

  it('does not require multiples of R15', () => {
    // Every current preset is one, but that is a fact about today's prices, not
    // a rule ADR 004 D3 states — enforcing it would block a price change.
    assert.deepEqual(normalisePresets([1000, 2000, 2500, 4000]), [1000, 2000, 2500, 4000]);
  });

  it('expects the count ADR 004 D3 fixed', () => {
    assert.equal(PRESET_COUNT, 4);
  });
});

describe('validateSettingsPatch', () => {
  it('leaves a patch without presets alone', () => {
    const patch = { last_exported_at: '2026-07-26T10:00:00.000Z' };
    assert.deepEqual(validateSettingsPatch(patch), patch);
  });

  it('validates presets when they are present', () => {
    assert.throws(() => validateSettingsPatch({ preset_cents: [1500, 3000] }), /exactly 4/);
  });

  it('tolerates an empty patch', () => {
    assert.deepEqual(validateSettingsPatch(), {});
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  DEFAULT_SETTINGS,
  MAX_NAME_LENGTH,
  PRESET_COUNT,
  normaliseName,
  normalisePresets,
  validateSettingsPatch,
} from '../src/data/rows.js';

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

  it('validates the name when it is present', () => {
    assert.throws(() => validateSettingsPatch({ owner_name: '   ' }), /enter a name/);
  });

  it('checks presets and name together, so one patch cannot half-apply', () => {
    // The settings sheet writes both in a single save.
    assert.deepEqual(validateSettingsPatch({ preset_cents: [100, 200, 300, 400], owner_name: ' Ayanda ' }), {
      preset_cents: [100, 200, 300, 400],
      owner_name: 'Ayanda',
    });
  });
});

/**
 * The name the app greets someone by.
 *
 * Asked once on first run and editable in Settings, so two screens write it —
 * which is why the rule lives at the repository boundary rather than in either
 * of them.
 */
describe('normaliseName', () => {
  it('keeps an ordinary name as typed', () => {
    assert.equal(normaliseName('Kwamza'), 'Kwamza');
  });

  it('trims, because a trailing space is invisible in a field and visible in the greeting', () => {
    assert.equal(normaliseName('  Kwamza  '), 'Kwamza');
  });

  it('collapses runs of whitespace inside the name', () => {
    assert.equal(normaliseName('Kwamza   M'), 'Kwamza M');
  });

  it('refuses blank, so it can never overwrite the first-run state', () => {
    // null is what makes the app ask. Storing "" would send the owner back to
    // the welcome screen with nothing explaining why.
    assert.throws(() => normaliseName(''), /enter a name/);
    assert.throws(() => normaliseName('   '), /enter a name/);
  });

  it('refuses a name too long for the Home header', () => {
    assert.equal(normaliseName('a'.repeat(MAX_NAME_LENGTH)).length, MAX_NAME_LENGTH);
    assert.throws(() => normaliseName('a'.repeat(MAX_NAME_LENGTH + 1)), /at most/);
  });

  it('refuses anything that is not text', () => {
    assert.throws(() => normaliseName(null), /must be text/);
    assert.throws(() => normaliseName(42), /must be text/);
  });

  it('ships with no name, which is what triggers the first-run question', () => {
    assert.equal(DEFAULT_SETTINGS.owner_name, null);
  });
});

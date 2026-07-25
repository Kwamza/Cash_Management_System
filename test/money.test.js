import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatRand, parseRandInput, toCents, toRand } from '../src/lib/money.js';

describe('toCents', () => {
  it('converts whole Rand', () => {
    assert.equal(toCents(15), 1500);
    assert.equal(toCents(0), 0);
  });

  it('survives binary float representation', () => {
    // 15.15 * 100 is 1514.9999999999998 — truncating here would lose a cent.
    assert.equal(toCents(15.15), 1515);
    assert.equal(toCents(0.29), 29);
    assert.equal(toCents(1.005), 101);
  });

  it('accepts numeric strings', () => {
    assert.equal(toCents('15.50'), 1550);
    assert.equal(toCents(' 9 '), 900);
  });

  it('rejects anything that is not a finite amount', () => {
    assert.throws(() => toCents('abc'), TypeError);
    assert.throws(() => toCents(NaN), TypeError);
    assert.throws(() => toCents(Infinity), TypeError);
    assert.throws(() => toCents(null), TypeError);
  });
});

describe('toRand', () => {
  it('converts back', () => {
    assert.equal(toRand(1500), 15);
    assert.equal(toRand(1515), 15.15);
  });

  it('refuses non-integer cents', () => {
    assert.throws(() => toRand(15.5), TypeError);
  });
});

describe('formatRand', () => {
  it('drops decimals on whole amounts', () => {
    assert.equal(formatRand(1500), 'R15');
    assert.equal(formatRand(0), 'R0');
  });

  it('keeps two decimals otherwise', () => {
    assert.equal(formatRand(1550), 'R15.50');
    assert.equal(formatRand(1505), 'R15.05');
  });

  it('groups thousands', () => {
    assert.equal(formatRand(214500), 'R2 145');
    assert.equal(formatRand(123456700), 'R1 234 567');
  });

  it('handles negatives, which reversals produce', () => {
    assert.equal(formatRand(-600), '-R6');
    assert.equal(formatRand(-1550), '-R15.50');
  });
});

describe('parseRandInput', () => {
  it('accepts what a person types', () => {
    assert.equal(parseRandInput('15'), 1500);
    assert.equal(parseRandInput('R15'), 1500);
    assert.equal(parseRandInput('r 15.50'), 1550);
    assert.equal(parseRandInput('15,50'), 1550); // comma as decimal point
  });

  it('returns null for incomplete input rather than throwing', () => {
    assert.equal(parseRandInput(''), null);
    assert.equal(parseRandInput('R'), null);
    assert.equal(parseRandInput('.'), null);
    assert.equal(parseRandInput('abc'), null);
    assert.equal(parseRandInput(undefined), null);
  });

  it('round-trips through formatRand', () => {
    for (const cents of [0, 500, 1500, 1550, 214500]) {
      assert.equal(parseRandInput(formatRand(cents)), cents);
    }
  });
});

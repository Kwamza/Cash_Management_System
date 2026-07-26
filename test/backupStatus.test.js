import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  STALE_AFTER_CHANGES,
  STALE_AFTER_DAYS,
  backupMessage,
  backupStatus,
} from '../src/data/backupStatus.js';

/**
 * When the app asks for a backup (ADR 005 D3).
 *
 * ADR 005 leaves the cadence open, so these pin the behaviour rather than
 * claiming the numbers are right. The rule they do assert is the one that
 * matters: the nudge stays quiet unless there is unexported work, because a
 * banner shown constantly gets dismissed without being read.
 */

const NOW = new Date(2026, 6, 26, 12, 0, 0);
const daysBefore = (n) => new Date(2026, 6, 26 - n, 12, 0, 0).toISOString();

const settings = (overrides) => ({
  last_exported_at: null,
  changes_since_export: 0,
  ...overrides,
});

describe('backupStatus', () => {
  it('stays quiet when nothing has changed since the last backup', () => {
    const status = backupStatus(settings({ last_exported_at: daysBefore(90), changes_since_export: 0 }), NOW);
    assert.equal(status.due, false);
    assert.equal(status.reason, null);
  });

  it('stays quiet on a fresh install with nothing recorded', () => {
    // The empty first-run state (ADR 003 D7). Nothing to lose yet.
    assert.equal(backupStatus(settings(), NOW).due, false);
  });

  it('asks immediately once there is work and no backup has ever been taken', () => {
    // The state the Phase 5 gate exists to prevent, so it does not wait for a
    // threshold — one real entry with no backup is the worst position to be in.
    const status = backupStatus(settings({ changes_since_export: 1 }), NOW);
    assert.equal(status.due, true);
    assert.equal(status.reason, 'never');
    assert.equal(status.daysSince, null);
  });

  it('asks again once the last backup is a week old', () => {
    const fresh = settings({ last_exported_at: daysBefore(1), changes_since_export: 3 });
    assert.equal(backupStatus(fresh, NOW).due, false);

    const stale = settings({
      last_exported_at: daysBefore(STALE_AFTER_DAYS),
      changes_since_export: 3,
    });
    const status = backupStatus(stale, NOW);
    assert.equal(status.due, true);
    assert.equal(status.reason, 'age');
    assert.equal(status.daysSince, STALE_AFTER_DAYS);
  });

  it('asks early in a busy week, before the calendar catches up', () => {
    const busy = settings({
      last_exported_at: daysBefore(2),
      changes_since_export: STALE_AFTER_CHANGES,
    });
    const status = backupStatus(busy, NOW);
    assert.equal(status.due, true);
    assert.equal(status.reason, 'volume');
  });

  it('counts calendar days, not elapsed hours', () => {
    // Backed up late last night, asked about early this morning: one day, not
    // zero. Local-time bucketing, like everything else in the app.
    const lastNight = new Date(2026, 6, 25, 23, 30, 0).toISOString();
    const thisMorning = new Date(2026, 6, 26, 7, 0, 0);
    const status = backupStatus(
      settings({ last_exported_at: lastNight, changes_since_export: 1 }),
      thisMorning,
    );
    assert.equal(status.daysSince, 1);
  });

  it('tolerates a settings row missing the fields entirely', () => {
    // A row recreated after a second tab cleared the database (see
    // dexieRepository) should not take the banner down with it.
    assert.doesNotThrow(() => backupStatus({}, NOW));
    assert.equal(backupStatus({}, NOW).due, false);
  });
});

describe('backupMessage', () => {
  it('names the count and why it is asking', () => {
    assert.equal(
      backupMessage(backupStatus(settings({ changes_since_export: 4 }), NOW)),
      '4 changes recorded and never backed up.',
    );
    assert.equal(
      backupMessage(
        backupStatus(
          settings({ last_exported_at: daysBefore(9), changes_since_export: 12 }),
          NOW,
        ),
      ),
      '12 changes since your last backup 9 days ago.',
    );
  });

  it('says "1 change", not "1 changes"', () => {
    assert.equal(
      backupMessage(backupStatus(settings({ changes_since_export: 1 }), NOW)),
      '1 change recorded and never backed up.',
    );
  });
});

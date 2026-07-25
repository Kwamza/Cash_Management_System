// Must come before anything that touches Dexie — Node has no IndexedDB.
import 'fake-indexeddb/auto';

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { SETTINGS_ID, createDb } from '../src/data/db.js';
import { createDexieRepository } from '../src/data/dexieRepository.js';

/**
 * Behaviour that only the persistent engine can have.
 *
 * The shared contract suite deliberately says nothing about storage mechanics —
 * it tests what any implementation must do. These are the cases that exist
 * because the store is a real database: one that several tabs share, and one
 * that enforces its own constraints.
 */

let counter = 0;
const freshDb = () => createDb(`engine-${process.pid}-${(counter += 1)}`);

describe('the settings row survives the database being cleared underneath', () => {
  it('recreates it rather than throwing', async () => {
    const db = freshDb();
    const repo = createDexieRepository(db);
    await repo.addTransaction({ kind: 'expense', paid_cents: 5000 });

    // What a second tab loading `?empty` does to this one.
    await db.settings.clear();

    // Previously both of these threw a raw TypeError on undefined.
    const settings = await repo.getSettings();
    assert.deepEqual(settings.preset_cents, [1500, 3000, 4500, 6000]);

    await repo.addTransaction({ kind: 'expense', paid_cents: 100 });
    assert.equal((await repo.getSettings()).changes_since_export, 1);
  });

  it('recreates it for saveSettings too', async () => {
    const db = freshDb();
    const repo = createDexieRepository(db);
    await repo.getSettings();
    await db.settings.clear();

    const saved = await repo.saveSettings({ preset_cents: [100, 200, 300, 400] });
    assert.deepEqual(saved.preset_cents, [100, 200, 300, 400]);
    assert.ok(await db.settings.get(SETTINGS_ID));
  });
});

describe('the database enforces customer uniqueness itself (ADR 001 D3)', () => {
  it('refuses a duplicate name_key inserted around findOrCreateCustomer', async () => {
    const db = freshDb();
    const repo = createDexieRepository(db);
    const customer = await repo.findOrCreateCustomer('Sipho');

    await assert.rejects(
      () =>
        db.customers.add({
          ...customer,
          id: 'a-different-id',
          name: 'SIPHO',
        }),
      (err) => err.name === 'ConstraintError',
      'the unique index must reject it, not just findOrCreateCustomer',
    );

    assert.equal(await db.customers.count(), 1);
  });
});

describe('schema', () => {
  it('carries no unused secondary index on transactions', async () => {
    const db = freshDb();
    await db.open();
    // Every read loads the table and filters in JavaScript, so an index here
    // would cost write time for nothing — and `deleted_at` could never answer
    // the question it looked like it answered, since IndexedDB omits records
    // whose indexed value is null.
    assert.deepEqual(
      db.transactions.schema.indexes.map((index) => index.keyPath),
      [],
    );
    assert.deepEqual(
      db.customers.schema.indexes.map((index) => index.keyPath),
      ['name_key'],
    );
  });
});

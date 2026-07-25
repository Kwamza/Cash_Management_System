// Must come before anything that touches Dexie — Node has no IndexedDB.
import 'fake-indexeddb/auto';

import { describe } from 'node:test';

import { createDb } from '../src/data/db.js';
import { createDexieRepository } from '../src/data/dexieRepository.js';
import { createMemoryRepository } from '../src/data/memoryRepository.js';
import { runContractTests } from './repositoryContract.js';

/*
 * The same contract, run against both engines.
 *
 * This is what makes the Phase 4 swap checkable rather than hopeful: if
 * IndexedDB satisfies every assertion the in-memory store does — the ADR 007
 * guards, the repayment cap, soft-delete visibility, local-time month keys —
 * then replacing one with the other cannot change what a screen sees.
 *
 * The in-memory implementation stays for exactly this reason. It is the
 * reference the persistent one is measured against.
 */

describe('contract: in-memory repository', () => {
  runContractTests(async () => createMemoryRepository());
});

describe('contract: Dexie repository (IndexedDB)', () => {
  // A fresh database per test, so no test can see another's rows.
  let counter = 0;
  runContractTests(async () => {
    counter += 1;
    return createDexieRepository(createDb(`contract-${process.pid}-${counter}`));
  });
});

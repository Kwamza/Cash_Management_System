import React from 'react';
import { createRoot } from 'react-dom/client';

import App from './App.jsx';
import './index.css';
import { createDb, isEmpty, load, wipe } from './data/db.js';
import { createDexieRepository } from './data/dexieRepository.js';
import { setRepository } from './data/repository.js';
import { seedData } from './data/seed.js';

const db = createDb();

/**
 * Development seeding, now that the database survives a reload.
 *
 * Seeding on every load was fine while the store was in memory. With
 * persistence it would trample anything entered by hand, which is the one thing
 * this phase exists to protect. So it only seeds an empty database, and the
 * two escape hatches are explicit:
 *
 *   ?reset   wipe and re-seed
 *   ?empty   wipe and leave empty — the first-run state a real user gets
 *
 * Production always starts empty and is never seeded (ADR 003 D7).
 */
async function prepareDatabase() {
  if (!import.meta.env.DEV) return;

  const params = new URLSearchParams(window.location.search);

  if (params.has('empty')) {
    await wipe(db);
    return;
  }
  if (params.has('reset')) {
    await wipe(db);
    await load(db, seedData());
    return;
  }
  if (await isEmpty(db)) {
    await load(db, seedData());
  }
}

/*
 * Phase 4: the repository is now backed by IndexedDB (ADR 003 D3). This is the
 * only line that knows which engine is in use — no screen does, which is what
 * ADR 005 D6's boundary was for.
 *
 * Seeding runs before the repository is constructed, because wiping clears the
 * settings row that the repository creates on startup.
 */
(async () => {
  await prepareDatabase();

  const repository = createDexieRepository(db);
  setRepository(repository);

  if (import.meta.env.DEV) {
    //   await repo.monthSummary('2026-07')
    //   await repo.customerBalances()
    window.repo = repository;
    window.db = db;
    console.info('[dev] Repository on IndexedDB, available as `repo`. Seed data is invented.');
  }

  createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
})();

import React from 'react';
import { createRoot } from 'react-dom/client';

import App from './App.jsx';
import './index.css';
import { createMemoryRepository } from './data/memoryRepository.js';
import { setRepository } from './data/repository.js';
import { emptyData, seedData } from './data/seed.js';

/*
 * Phase 1 runs on the in-memory repository. Phase 4 swaps this one line for
 * the Dexie implementation — and nothing below it, or in any screen, should
 * need to change (ADR 005 D6).
 *
 * Seed data is development-only. The app ships with an empty store
 * (ADR 003 D7), so `?empty` loads that first-run state in dev — the empty
 * screens are what a real user sees on day one and need looking at too.
 */
const startEmpty =
  !import.meta.env.DEV || new URLSearchParams(window.location.search).has('empty');
const repository = createMemoryRepository(startEmpty ? emptyData() : seedData());
setRepository(repository);

if (import.meta.env.DEV) {
  // Phase 1 exit criterion: the seeded repository is queryable from the console.
  //   await repo.monthSummary('2026-07')
  //   await repo.customerBalances()
  window.repo = repository;
  console.info('[dev] Seeded in-memory repository available as `repo`. Fabricated data.');
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

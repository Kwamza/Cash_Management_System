import { useCallback, useEffect, useState } from 'react';

import { monthKey } from '../data/derive.js';
import { getRepository } from '../data/repository.js';

/**
 * Everything the screens need that is not tied to a chosen month, plus this
 * month's figures for Home. `reload` is called after every write.
 *
 * Screens go through this rather than calling the repository themselves, so
 * there is one place that knows what a screen needs — and one place to revisit
 * when Phase 4 swaps in Dexie and these calls start hitting real storage.
 *
 * `version` increments on every reload. Anything loading its own slice keys off
 * it, so a write on one screen refreshes the others (see useMonthTransactions).
 */
export default function useAppData() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    try {
      const repo = getRepository();
      const month = monthKey(new Date());
      const [summary, owedCents, customers, settings, months, balances] = await Promise.all([
        repo.monthSummary(month),
        repo.totalOwedCents(),
        repo.listCustomers(),
        repo.getSettings(),
        repo.listMonths(),
        repo.customerBalances(),
      ]);
      setData((previous) => ({
        month,
        summary,
        owedCents,
        customers,
        settings,
        months,
        balances,
        version: (previous?.version ?? 0) + 1,
      }));
    } catch (err) {
      setError(err);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { data, error, reload };
}

import { useEffect, useState } from 'react';

import { getRepository } from '../data/repository.js';

/**
 * Transactions for one month, newest first (ADR 001 D5 — one continuous
 * ledger, filtered by month for display).
 *
 * Re-runs when `version` changes, so a sale recorded on Home refreshes an open
 * Ledger without either screen knowing about the other.
 *
 * @param {string} month  local-time "YYYY-MM" key
 * @param {number} version  bumped by useAppData on every reload
 * @returns {{rows: object[]|null, error: Error|null}}
 */
export default function useMonthTransactions(month, version) {
  const [state, setState] = useState({ rows: null, error: null });

  useEffect(() => {
    let cancelled = false;
    setState({ rows: null, error: null });

    getRepository()
      .listTransactions({ month })
      .then((rows) => {
        if (!cancelled) setState({ rows, error: null });
      })
      .catch((error) => {
        // Without this the screen sits on "Loading…" forever and the failure
        // surfaces only as an unhandled rejection in the console.
        if (!cancelled) setState({ rows: null, error });
      });

    return () => {
      cancelled = true;
    };
  }, [month, version]);

  return state;
}

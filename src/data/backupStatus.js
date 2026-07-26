/**
 * When to nudge for a backup (ADR 005 D3).
 *
 * A pure rule over the settings row, kept out of the component so the cadence
 * can be argued about and tested on its own — ADR 005 leaves "nudge cadence
 * tuning" open, so these numbers are a starting position rather than a finding.
 *
 * The nudge ADR 005 D3 asks for is "gentle and dismissible, not a blocking
 * modal". The failure mode to design against is not missing a nudge, it is
 * showing one so often that it gets dismissed reflexively and stops being read.
 * So the rule stays silent unless there is genuinely unexported work.
 */

/** A week of trading is roughly what the owner would be willing to re-enter. */
export const STALE_AFTER_DAYS = 7;

/**
 * ADR 002 measured 5–16 sales a day, so fifty changes is three to ten days of
 * work. It catches a busy stretch before the calendar does.
 */
export const STALE_AFTER_CHANGES = 50;

/** Local midnight, so "days ago" counts calendar days like the rest of the app. */
const startOfLocalDay = (when) => {
  const d = new Date(when);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** Whole calendar days between two instants. Rounded, so a DST shift cannot bite. */
const daysBetween = (from, to) =>
  Math.round((startOfLocalDay(to) - startOfLocalDay(from)) / 86_400_000);

/**
 * @param {{last_exported_at: string|null, changes_since_export: number}} settings
 * @param {Date} [now]
 * @returns {{due: boolean, reason: 'never'|'age'|'volume'|null,
 *            changes: number, daysSince: number|null}}
 */
export function backupStatus(settings, now = new Date()) {
  const changes = settings.changes_since_export ?? 0;
  const lastExported = settings.last_exported_at ?? null;
  const daysSince = lastExported ? daysBetween(lastExported, now) : null;
  const base = { changes, daysSince };

  // Nothing has changed since the last backup, so the backup is still accurate
  // and there is nothing to ask for — however long ago it was taken.
  if (changes === 0) return { ...base, due: false, reason: null };

  // Never backed up at all, with real work recorded. This is the state the
  // Phase 5 gate exists to prevent, so it nudges on the first change rather
  // than waiting for a threshold.
  if (!lastExported) return { ...base, due: true, reason: 'never' };

  if (daysSince >= STALE_AFTER_DAYS) return { ...base, due: true, reason: 'age' };
  if (changes >= STALE_AFTER_CHANGES) return { ...base, due: true, reason: 'volume' };

  return { ...base, due: false, reason: null };
}

/** The nudge's wording, so the rule and its phrasing stay in one place. */
export function backupMessage(status) {
  const count = `${status.changes} ${status.changes === 1 ? 'change' : 'changes'}`;
  if (status.reason === 'never') return `${count} recorded and never backed up.`;
  if (status.reason === 'age') {
    return `${count} since your last backup ${status.daysSince} days ago.`;
  }
  return `${count} since your last backup.`;
}

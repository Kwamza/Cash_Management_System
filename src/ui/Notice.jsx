import { useState } from 'react';

/**
 * A banner for something the owner needs to know before trusting the app with
 * real money. Dismissal lasts the session — these are safety notices, so they
 * come back on the next launch rather than disappearing for good.
 */
export default function Notice({ children, dismissKey, action }) {
  const [dismissed, setDismissed] = useState(
    () => Boolean(dismissKey) && sessionStorage.getItem(`notice:${dismissKey}`) === 'dismissed',
  );

  if (dismissed) return null;

  const dismiss = () => {
    sessionStorage.setItem(`notice:${dismissKey}`, 'dismissed');
    setDismissed(true);
  };

  // Kept deliberately tight. On a 667px phone the Home screen's figures sit
  // right at the fold (ADR 002 D8 wants them in sight), so every row this
  // banner takes is a row they lose.
  return (
    <div className="mb-2 flex items-start gap-2 rounded-lg bg-warn-bg px-3 py-2 text-warn-ink">
      <p className="flex-1 text-[12.5px] leading-snug">
        {children}
        {/*
          Inline rather than on its own row: a banner that tells the owner to do
          something and then makes them find where is barely better than saying
          nothing, but a second row would cost the height the Phase 4 review
          fought to get back for the month figures.
        */}
        {action ? (
          <>
            {' '}
            <button
              type="button"
              onClick={action.onClick}
              className="font-bold underline underline-offset-2"
            >
              {action.label}
            </button>
          </>
        ) : null}
      </p>
      {dismissKey ? (
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss"
          className="-mt-0.5 -mr-1 shrink-0 px-1 text-base leading-none opacity-70"
        >
          ×
        </button>
      ) : null}
    </div>
  );
}

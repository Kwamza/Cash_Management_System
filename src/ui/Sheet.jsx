import { useEffect, useState } from 'react';

import useBackButton from '../hooks/useBackButton.js';
import { SHEET } from '../lib/backButton.js';

/**
 * Bottom sheet. Every entry surface in this app is one of these (ADR 002 D4,
 * ADR 006 D3) — the thumb is at the bottom of the phone, so that is where
 * things that need tapping belong.
 *
 * Children unmount when the sheet closes, so each open starts with fresh state.
 * That is what lets the confirm sheet re-prefill Paid without any reset code.
 *
 * Because every entry surface goes through here, "dismiss" only has to be
 * written once — which is why Android's back button is handled in this file
 * too, next to Escape, rather than in each of the five sheets (ADR 010).
 */
export default function Sheet({ open, onClose, title, children }) {
  const [rendered, setRendered] = useState(open);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (open) {
      setRendered(true);
      // A frame's delay, so the browser paints the off-screen position first
      // and the transition actually runs.
      const frame = requestAnimationFrame(() => setShown(true));
      return () => cancelAnimationFrame(frame);
    }
    setShown(false);
    const timer = setTimeout(() => setRendered(false), 200);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  /*
   * Back closes the sheet, the same as Escape and the same as tapping the
   * overlay. It deliberately does not step backwards *inside* a sheet: the sale
   * flow's keypad has its own Back control (ADR 006 D3), and a gesture that
   * sometimes rewinds a step and sometimes dismisses the whole thing is harder
   * to predict than one that always dismisses.
   */
  useBackButton(open, SHEET, onClose);

  if (!rendered) return null;

  return (
    <>
      <div
        onClick={onClose}
        className={`fixed inset-0 z-10 bg-black/45 transition-opacity duration-200 ${
          shown ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`fixed bottom-0 left-1/2 z-20 w-full max-w-[430px] -translate-x-1/2 rounded-t-3xl border border-b-0 border-line bg-card px-4 pt-2 transition-transform duration-200 ease-out ${
          shown ? 'translate-y-0' : 'translate-y-full'
        }`}
        style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-line" />
        {title ? <h2 className="mb-3 text-lg font-semibold">{title}</h2> : null}
        {children}
      </div>
    </>
  );
}

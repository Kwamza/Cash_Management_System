import { useCallback, useEffect, useRef, useState } from 'react';

/** Brief confirmation after a save, so a two-tap action still gives feedback. */
export function useToast() {
  const [message, setMessage] = useState(null);
  const timer = useRef(null);

  const show = useCallback((text) => {
    setMessage(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(null), 2200);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return { message, show };
}

export default function Toast({ message }) {
  return (
    <div
      aria-live="polite"
      className={`pointer-events-none fixed bottom-24 left-1/2 z-30 -translate-x-1/2 rounded-xl bg-ink px-4 py-2.5 text-sm font-semibold text-bg transition-all duration-200 ${
        message ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0'
      }`}
    >
      {message}
    </div>
  );
}

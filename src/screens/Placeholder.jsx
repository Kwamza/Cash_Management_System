/**
 * Tabs that exist in the shell (ADR 006 D1) but are built later. Says what is
 * coming and when, rather than showing an empty screen that reads as a bug.
 */
export default function Placeholder({ title, phase, children }) {
  return (
    <div className="mt-10 px-2 text-center">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mx-auto mt-2 max-w-[20rem] text-sm leading-relaxed text-muted">{children}</p>
      <p className="mt-4 inline-block rounded-full border border-line px-3 py-1 text-xs font-semibold text-muted">
        Phase {phase}
      </p>
    </div>
  );
}

/**
 * One key of a keypad (ADR 004 D4).
 *
 * Shared by the sale flow's amount entry and the lock screen. They are
 * unrelated features, but a phone has one idea of how big a thing your thumb
 * hits should be, and two keypads in one app that differ slightly in padding or
 * radius read as a mistake.
 */
export default function Key({ children, onClick, disabled, className = '' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`rounded-2xl border border-line bg-bg py-4 text-2xl font-semibold disabled:opacity-40 ${className}`}
    >
      {children}
    </button>
  );
}

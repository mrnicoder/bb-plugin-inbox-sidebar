import type { ReactNode } from "react";

/** A section of the inbox list: a header button (▸ / ▾, title · count) over rows shown only while open. */
export function CollapsibleSection({ title, count, open, onToggle, children }: {
  title: string;
  count?: number;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="px-2 pb-0.5 pt-2 text-xs font-medium text-sidebar-foreground/70 hover:text-sidebar-foreground"
      >
        {open ? "▾" : "▸"} {title}
        {count === undefined ? null : ` · ${count}`}
      </button>
      {open ? children : null}
    </section>
  );
}

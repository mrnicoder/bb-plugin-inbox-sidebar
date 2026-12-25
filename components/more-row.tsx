import { useState } from "react";
import { cn } from "@/lib/utils";
import { useLimits } from "../hooks/useLimits.ts";
import { useT } from "../hooks/useT.ts";

const moreButton = cn("py-1 text-left text-xs text-sidebar-foreground/70 hover:text-sidebar-foreground", "max-sm:py-1.5");

/** «Ещё N» while rows are left, «Свернуть» once any were revealed. */
export function MoreRow({ left, expanded, onMore, onCollapse }: { left: number; expanded: boolean; onMore: () => void; onCollapse: () => void }) {
  const t = useT();
  if (left <= 0 && !expanded) return null;
  return (
    <div className="flex gap-3 pl-5">
      {left > 0 ? (
        <button type="button" onClick={onMore} className={moreButton}>
          {t.moreCount(left)}
        </button>
      ) : null}
      {expanded ? (
        <button type="button" onClick={onCollapse} className={moreButton}>
          {t.collapse}
        </button>
      ) : null}
    </div>
  );
}

/** A flat section capped at `visible` (default `sectionVisible`) rows, with or without a filter: «Ещё N» reveals the rest `moreStep` rows at a time. */
export function CappedRows<T>({ items, render, visible }: { items: readonly T[]; render: (item: T) => React.ReactNode; visible?: number }) {
  const { sectionVisible, moreStep } = useLimits();
  // Rows revealed on top of the initial cap, so a changed setting moves the cap without a reset.
  const [extra, setExtra] = useState(0);
  const shown = (visible ?? sectionVisible) + extra;
  return (
    <div className="flex flex-col gap-0.5">
      {items.slice(0, shown).map(render)}
      <MoreRow
        left={items.length - shown}
        expanded={extra > 0}
        onMore={() => setExtra((n) => n + moreStep)}
        onCollapse={() => setExtra(0)}
      />
    </div>
  );
}

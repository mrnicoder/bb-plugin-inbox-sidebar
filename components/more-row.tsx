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

/**
 * The first `cap` items plus `extra` revealed ones, then the items past them that `keep` names. `left` counts the rest.
 * A kept item does not use up `extra`: it was on the screen already, so a click on «Ещё» would show nothing new.
 */
export function cappedRows<T>(items: readonly T[], cap: number, extra: number, keep: (item: T) => boolean = () => false): { rows: T[]; left: number } {
  let end = cap;
  for (let room = extra; room > 0 && end < items.length; end += 1) if (!keep(items[end] as T)) room -= 1;
  const rows = [...items.slice(0, end), ...items.slice(end).filter(keep)];
  return { rows, left: items.length - rows.length };
}

/** A list capped at `visible` (default `sectionVisible`) rows, with or without a filter: «Ещё N» reveals the rest `moreStep` rows at a time. */
export function CappedRows<T>({
  items,
  render,
  visible,
  keep,
}: {
  items: readonly T[];
  /** `shown`: every row on the screen, in order. */
  render: (item: T, index: number, shown: readonly T[]) => React.ReactNode;
  visible?: number;
  /** An item that shows even past the cap: right after it, until «Ещё» reaches its own place. */
  keep?: (item: T) => boolean;
}) {
  const { sectionVisible, moreStep } = useLimits();
  // Rows revealed on top of the initial cap, so a changed setting moves the cap without a reset.
  const [extra, setExtra] = useState(0);
  const { rows, left } = cappedRows(items, visible ?? sectionVisible, extra, keep);
  return (
    <div className="flex flex-col gap-0.5">
      {rows.map(render)}
      <MoreRow
        left={left}
        expanded={extra > 0}
        onMore={() => setExtra((n) => n + moreStep)}
        onCollapse={() => setExtra(0)}
      />
    </div>
  );
}

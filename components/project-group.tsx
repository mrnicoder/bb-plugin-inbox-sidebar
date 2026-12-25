import { useState } from "react";
import { Eye, EyeOff, Palette, Pin, PinOff, SquarePen } from "lucide-react";
import { cn } from "@/lib/utils";
import { dropBefore } from "../lib/model.ts";
import type { ProjectChip, ProjectSection } from "../lib/model.ts";
import { useLimits } from "../hooks/useLimits.ts";
import { useT } from "../hooks/useT.ts";
import { Chip } from "./chip.tsx";
import { MoreRow } from "./more-row.tsx";
import { Tip } from "./tip.tsx";
import { Reorderable } from "./reorderable.tsx";
import { TreeRow } from "./thread-row.tsx";
import type { RowContext } from "./thread-row.tsx";

const buttonBase = "items-center justify-center rounded text-sidebar-foreground/70 hover:bg-sidebar-border hover:text-sidebar-foreground";

export function ProjectGroup({
  section,
  chip,
  expanded,
  ctx,
  onToggleExpanded,
  onNewThread,
  onTogglePinned,
  onStyle,
  onMoveThread,
  hidden = false,
  onToggleHidden,
  reorderDisabled = false,
}: {
  section: ProjectSection;
  chip: ProjectChip;
  expanded: boolean;
  ctx: RowContext;
  onToggleExpanded: () => void;
  /** Pencil button: bb's new-thread screen with this project selected. */
  onNewThread: () => void;
  onTogglePinned: () => void;
  onStyle: () => void;
  onMoveThread: (id: string, beforeId: string | null) => void;
  hidden?: boolean;
  onToggleHidden: () => void;
  /** True while the list is filtered: a partial order would drop hidden items' ranks. */
  reorderDisabled?: boolean;
}) {
  const t = useT();
  const { moreStep } = useLimits();
  // «Ещё» opens hidden threads in pages, not all at once.
  const [shown, setShown] = useState(0);
  const rows = [...section.rows, ...section.hidden.slice(0, shown)];
  const left = section.hidden.length - Math.min(shown, section.hidden.length);
  // Touch has no hover: buttons show while the project is open, sized for a finger.
  const hoverButton = ctx.compact
    ? cn(buttonBase, "size-8", expanded ? "flex" : "hidden")
    : // Zero width until hover or focus, never display:none: Tab must reach the buttons.
      cn(
        buttonBase,
        "flex size-6 max-w-0 overflow-hidden opacity-0 focus-visible:ring-1 focus-visible:ring-ring",
        "group-hover/project:max-w-6 group-hover/project:opacity-100",
        "group-focus-within/project:max-w-6 group-focus-within/project:opacity-100",
      );
  return (
    <section>
      <div className="group/project flex items-center gap-0.5 rounded-md pr-1 hover:bg-sidebar-accent">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggleExpanded}
          className="flex min-w-0 flex-1 items-center gap-2 py-1 pl-2 text-left text-sm text-sidebar-foreground"
        >
          <Chip chip={chip} className="size-4" />
          <span className="min-w-0 truncate">{section.project.name}</span>
          <span className="hidden shrink-0 text-xs text-sidebar-foreground/70 group-hover/project:inline">
            {section.count}
          </span>
        </button>
        {section.pinned && !(ctx.compact && expanded) ? (
          <Pin className="size-3 text-sidebar-foreground/70 group-hover/project:hidden" aria-label={t.projectPinned} />
        ) : null}
        <Tip label={t.tipNewThread}>
          <button type="button" aria-label={t.projectNewThread} onClick={onNewThread} className={hoverButton}>
            <SquarePen className="size-3.5" aria-hidden="true" />
          </button>
        </Tip>
        <Tip label={hidden ? t.tipShow : t.tipHide}>
          <button
            type="button"
            aria-label={hidden ? t.projectShow : t.projectHide}
            onClick={onToggleHidden}
            className={hoverButton}
          >
            {hidden ? <Eye className="size-3.5" aria-hidden="true" /> : <EyeOff className="size-3.5" aria-hidden="true" />}
          </button>
        </Tip>
        <Tip label={t.tipStyle}>
          <button type="button" aria-label={t.projectStyle} onClick={onStyle} className={hoverButton}>
            <Palette className="size-3.5" aria-hidden="true" />
          </button>
        </Tip>
        <Tip label={section.pinned ? t.tipUnpin : t.tipPin}>
          <button
            type="button"
            aria-pressed={section.pinned}
            aria-label={section.pinned ? t.projectUnpin : t.projectPin}
            onClick={onTogglePinned}
            className={cn(hoverButton, section.pinned && "text-sidebar-foreground")}
          >
            {section.pinned ? <PinOff className="size-3.5" aria-hidden="true" /> : <Pin className="size-3.5" aria-hidden="true" />}
          </button>
        </Tip>
      </div>
      {expanded ? (
        <div className="flex flex-col gap-0.5 pl-3">
          {rows.map((node) => (
            <Reorderable
              key={node.thread.id}
              disabled={reorderDisabled}
              kind="thread"
              group={section.project.id}
              id={node.thread.id}
              ids={section.rootIds}
              onMove={(id, beforeId) => onMoveThread(id, dropBefore(section, node.thread.id, beforeId))}
            >
              <TreeRow node={node} ctx={ctx} />
            </Reorderable>
          ))}
          <MoreRow left={left} expanded={shown > 0} onMore={() => setShown((n) => n + moreStep)} onCollapse={() => setShown(0)} />
        </div>
      ) : null}
    </section>
  );
}

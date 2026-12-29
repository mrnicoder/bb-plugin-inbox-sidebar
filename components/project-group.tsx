import { Eye, EyeOff, Palette, Pin, PinOff, SquarePen } from "lucide-react";
import { cn } from "@/lib/utils";
import { containsThread, dropBefore, findThread } from "../lib/model.ts";
import type { ProjectChip, ProjectSection } from "../lib/model.ts";
import { useLimits } from "../hooks/useLimits.ts";
import { useT } from "../hooks/useT.ts";
import { Chip } from "./chip.tsx";
import { CappedRows } from "./more-row.tsx";
import { Tip } from "./tip.tsx";
import { Reorderable } from "./reorderable.tsx";
import { ThreadRow, TreeRow } from "./thread-row.tsx";
import type { RowContext } from "./thread-row.tsx";

const buttonBase = "items-center justify-center rounded text-sidebar-foreground/70 hover:bg-sidebar-border hover:text-sidebar-foreground";

export function ProjectGroup({
  section,
  chip,
  expanded,
  hasOpenThread,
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
  /** The open thread is of this project, even when the filter or a machine tab hides it. */
  hasOpenThread: boolean;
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
  const roots = [...section.rows, ...section.hidden];
  const { highlightCurrentProject } = useLimits();
  const current = highlightCurrentProject && hasOpenThread;
  const openNode = current ? findThread(roots, ctx.activeThreadId) : undefined;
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
      <div
        className={cn("group/project flex items-center gap-0.5 rounded-md pr-1", current ? "bbs-project-current" : "hover:bg-sidebar-accent")}
        style={current ? ({ "--bbs-project": chip.color } as React.CSSProperties) : undefined}
      >
        <button
          type="button"
          aria-expanded={expanded}
          aria-current={current ? "true" : undefined}
          onClick={onToggleExpanded}
          className="flex min-w-0 flex-1 items-center gap-2 py-1 pl-2 text-left text-sm text-sidebar-foreground"
        >
          <Chip chip={chip} className="size-4" />
          <span className={cn("min-w-0 truncate", current && "font-semibold")}>{section.project.name}</span>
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
        <div className="pl-3">
          <CappedRows
            items={roots}
            visible={section.rows.length}
            keep={(node) => containsThread(node, ctx.activeThreadId)}
            render={(node, show) => (
              <Reorderable
                key={node.thread.id}
                disabled={reorderDisabled}
                kind="thread"
                group={section.project.id}
                id={node.thread.id}
                // Only itself: the neighbour in the full order may be off the screen, so `dropBefore` picks it. Null = the lower half.
                ids={[node.thread.id]}
                onMove={(id, beforeId) =>
                  onMoveThread(id, dropBefore(section, show, ctx.drafts, id, node.thread.id, beforeId === null ? "after" : "before"))
                }
              >
                <TreeRow node={node} ctx={ctx} />
              </Reorderable>
            )}
          />
        </div>
      ) : openNode !== undefined ? (
        // Draggable only to cancel the drag here: otherwise the row would drag the whole project around it.
        <div
          className="pl-3"
          draggable
          onDragStart={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          {/* The key folds the row's own «Ещё» when another thread opens. */}
          <ThreadRow key={openNode.thread.id} thread={openNode.thread} state={openNode.state} ctx={ctx} />
        </div>
      ) : null}
    </section>
  );
}

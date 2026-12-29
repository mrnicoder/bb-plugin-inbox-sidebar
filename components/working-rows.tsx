import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { containsThread } from "../lib/model.ts";
import type { ProjectChip, TreeNode } from "../lib/model.ts";
import { toggleWorkingGroup, useWorkingFolded } from "../lib/view-store.ts";
import { Chip } from "./chip.tsx";
import { useCappedRows } from "./more-row.tsx";
import { ThreadRow, childrenClass } from "./thread-row.tsx";
import type { RowContext } from "./thread-row.tsx";

/**
 * «Работают»: working threads under their parents. A parent that works is a usual row; one that does not is a header that folds its group.
 * The limit counts rows, not headers; a folded group is one row. `unfold`: the filter runs, its matches must show.
 */
export function WorkingRows({ nodes, chips, ctx, unfold }: {
  nodes: readonly TreeNode[];
  chips: ReadonlyMap<string, ProjectChip>;
  ctx: RowContext;
  unfold: boolean;
}) {
  const folded = useWorkingFolded();
  const isOpen = (node: TreeNode) => unfold || !folded.has(node.thread.id);
  const rowsOf = (list: readonly TreeNode[]): TreeNode[] =>
    list.flatMap((node) => {
      const inside = isOpen(node) ? rowsOf(node.children) : [];
      return node.state === "working" || !isOpen(node) ? [node, ...inside] : inside;
    });
  const { rows, more } = useCappedRows(rowsOf(nodes), { keep: (node) => containsThread(node, ctx.activeThreadId) });
  const shown = new Set(rows);
  const draw = (node: TreeNode, parent?: TreeNode): React.ReactNode => {
    const { thread } = node;
    const open = isOpen(node);
    const children = open ? node.children.map((child) => draw(child, node)).filter((child) => child !== null) : [];
    if (!shown.has(node) && children.length === 0) return null;
    // The parent's icon already names the project.
    const chip = thread.projectId === parent?.thread.projectId ? undefined : chips.get(thread.projectId);
    const Chevron = open ? ChevronDown : ChevronRight;
    return (
      <div key={thread.id} data-bbs-group={thread.id}>
        {node.state === "working" ? (
          <ThreadRow
            thread={thread}
            state={node.state}
            chip={chip}
            ctx={ctx}
            childCount={node.children.length > 0 ? node.children.length : undefined}
            childrenOpen={open}
            onToggleChildren={toggleWorkingGroup}
          />
        ) : (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => toggleWorkingGroup(thread.id)}
            className={cn(
              "flex w-full items-center rounded-md py-1 pr-1 text-left text-sm text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-sidebar-ring",
              ctx.compact && "min-h-8",
            )}
          >
            <span className="flex w-3 shrink-0 justify-center">
              <Chevron className="size-3" aria-hidden="true" />
            </span>
            <span className="flex min-w-0 items-center gap-1.5 pl-1.5">
              {chip === undefined ? null : <Chip chip={chip} className="size-3.5" />}
              <span className="min-w-0 truncate">{thread.displayTitle}</span>
              <span className="shrink-0 rounded bg-sidebar-border/70 px-1 text-[10px] leading-4">{node.children.length}</span>
            </span>
          </button>
        )}
        {children.length > 0 ? <div className={childrenClass}>{children}</div> : null}
      </div>
    );
  };
  return (
    <div className="flex flex-col gap-0.5">
      {nodes.map((node) => draw(node))}
      {more}
    </div>
  );
}

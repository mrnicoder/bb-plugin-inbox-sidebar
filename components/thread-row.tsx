import { memo, useState } from "react";
import {
  experimental_ThreadActionsContextMenu as ThreadActionsContextMenu,
  experimental_ThreadActionsMenu as ThreadActionsMenu,
} from "@get-bb/plugin-sdk/app";
import type { PluginThreadActionTarget } from "@get-bb/plugin-sdk/app";
import { Archive, Check, ChevronDown, ChevronRight, Clock, Ellipsis, Pencil, SendHorizontal, Server, Square, Undo2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { shortHostName, threadHostChip, threadHostId } from "../lib/hosts.ts";
import type { Host } from "../lib/hosts.ts";
import type { ProjectChip, ThreadLike, ThreadState, TreeNode } from "../lib/model.ts";
import { statusName } from "../lib/i18n.ts";
import { canClose, relativeTime, sameNode } from "../lib/model.ts";
import { neighborIndex } from "../lib/nav.ts";
import { toggleChildren, useChildrenOpen } from "../lib/view-store.ts";
import { useT } from "../hooks/useT.ts";
import { Chip } from "./chip.tsx";
import { HostStatusDot } from "./styles.tsx";
import { Tip } from "./tip.tsx";

export interface RowActions {
  postpone: (id: string) => void;
  unpostpone: (id: string) => void;
  close: (id: string) => void;
  archive: (id: string) => void;
  unarchive: (id: string) => void;
  styleProject: (projectId: string) => void;
  /** Stops the thread's server tasks; nothing is written to the thread. */
  stopServer: (id: string) => void;
}

/** What every row needs besides its own thread. */
export interface RowContext {
  now: number;
  activeThreadId: string | null;
  /** Colour of the open thread's project; absent when the highlight setting is off. */
  activeColor?: string;
  /** The stripe at the left of the open thread; drawn only together with `activeColor`. */
  activeStripe: boolean;
  drafts: ReadonlySet<string>;
  /** Stable function, not a map: a target changes only together with its thread object, which renders the row anyway. */
  targetOf: (id: string) => PluginThreadActionTarget | undefined;
  actions: RowActions;
  onNavigate: () => void;
  /** Opens a thread of the second laptop on its own server. */
  openOnPeer: (threadId: string) => void;
  hostsById: ReadonlyMap<string, Host>;
  primaryHostId: string | null;
  hostScope: string | null;
  /** Touch screen: no hover, so «…» stays visible and grows to a finger-sized target. */
  compact: boolean;
}

const buttonClass =
  "flex size-6 items-center justify-center rounded text-sidebar-foreground/70 hover:bg-sidebar-border hover:text-sidebar-foreground focus-visible:ring-1 focus-visible:ring-ring";

/** The row after `row` (else the one before): where focus goes when `row` leaves the list. */
function neighborRow(row: HTMLElement): HTMLElement | null {
  const rows = Array.from((row.closest(".bbs-root") ?? document).querySelectorAll<HTMLElement>("[data-bbs-row]"));
  const at = neighborIndex(rows.length, rows.indexOf(row));
  return at === null ? null : (rows[at] ?? null);
}

/** Runs `act`; if it removes the focused element (the row left the list), focus moves to the neighbouring row. */
export function withFocusHandoff(from: HTMLElement, act: () => void): void {
  const row = from.closest<HTMLElement>("[data-bbs-row]");
  const neighbor = row === null ? null : neighborRow(row);
  // A thread can have a row in several sections: the one the action came from goes first, then the one the neighbour stood in.
  const sections = [row, neighbor].map((item) => item?.closest("section"));
  act();
  const id = neighbor?.dataset.threadId;
  if (id === undefined) return;
  // Two frames: the optimistic update renders first, then the row is gone.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active !== null && active !== document.body && active.isConnected) return;
      // By id, not the element: the child of an archived parent becomes a root, and its row is mounted anew.
      const link = `[data-bbs-row][data-thread-id="${CSS.escape(id)}"] a`;
      sections.map((section) => section?.querySelector<HTMLElement>(link)).find((found) => found != null)?.focus();
    }),
  );
}

function IconButton({ label, tip, icon: Glyph, className, onClick }: { label: string; tip: string; icon: LucideIcon; className?: string; onClick: (button: HTMLElement) => void }) {
  return (
    <Tip label={tip}>
      <button
        type="button"
        aria-label={label}
        className={cn(buttonClass, className)}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onClick(event.currentTarget);
        }}
      >
        <Glyph className="size-3.5" aria-hidden="true" />
      </button>
    </Tip>
  );
}

/** 14px slot at the left; the colour sits on the icon only. A draft shows a pencil when nothing stronger is there. */
function StatusIcon({ state, draft, queued, dimmed }: { state: ThreadState; draft: boolean; queued: string; dimmed: boolean }) {
  let glyph: React.ReactNode = null;
  if (state === "needs") glyph = <span className="text-[13px] font-bold">?</span>;
  else if (state === "failed") glyph = <span className="text-[13px] font-bold">!</span>;
  else if (queued === "failed") glyph = <SendHorizontal className="size-3 text-[var(--bbs-needs)]" />;
  else if (queued === "waiting") glyph = <SendHorizontal className="size-3 text-sidebar-foreground/70" />;
  else if (state === "working") glyph = <span className="bbs-ring" />;
  else if (state === "postponed") glyph = <Clock className="size-3" />;
  else if (draft) glyph = <Pencil className="size-3 text-sidebar-foreground/70" />;
  else if (state === "unread") glyph = <span className="size-2 rounded-full bg-[var(--bbs-c)]" />;
  return (
    <span
      aria-hidden="true"
      className={cn("flex size-3.5 shrink-0 items-center justify-center text-[var(--bbs-c)]", `bbs-s-${state}`, dimmed && "opacity-[.45]")}
    >
      {glyph}
    </span>
  );
}

interface ThreadRowProps {
  thread: ThreadLike;
  state: ThreadState;
  /** Project glyph before the title; omitted inside a project's own tree. */
  chip?: ProjectChip;
  depth?: number;
  ctx: RowContext;
  /** Number of child threads; the chevron shows when there are any. */
  childCount?: number;
  /** Whether the children show and what the chevron does; absent = as remembered for the tree in «Проекты». */
  childrenOpen?: boolean;
  onToggleChildren?: (id: string) => void;
}

/** Children under their parent's row: a guide line at the left. */
export const childrenClass = "ml-[18px] flex flex-col gap-0.5 border-l border-sidebar-border pl-1";

/** The row's markup; exported so that a test can render both states of «Ещё». */
export function ThreadRowLayout({
  thread,
  state,
  chip,
  depth = 0,
  ctx,
  childCount,
  childrenOpen: ownOpen,
  onToggleChildren = toggleChildren,
  actionsOpen,
  onActionsOpen,
}: ThreadRowProps & {
  /** Touch row without bb's menu: its buttons are unfolded in place of the date. */
  actionsOpen: boolean;
  onActionsOpen: (open: boolean) => void;
}) {
  const t = useT();
  const treeOpen = useChildrenOpen(thread.id);
  const childrenOpen = ownOpen ?? treeOpen;
  const open = thread.id === ctx.activeThreadId;
  const color = open ? ctx.activeColor : undefined;
  const archived = thread.isArchived;
  const draft = ctx.drafts.has(thread.id);
  const target = ctx.targetOf(thread.id);
  const statusLabel = statusName(t, state, draft, thread.queuedWork);
  const hostId = threadHostId(thread, ctx.primaryHostId);
  const host = hostId === null ? undefined : ctx.hostsById.get(hostId);
  const hostChip = threadHostChip(host, ctx.hostsById.size, ctx.hostScope, ctx.primaryHostId);
  const dimmed = ctx.hostsById.size >= 2 && host?.status === "disconnected";
  const timeTitle = [t.timeLastActivity(thread.updatedAt), t.timeCreated(thread.createdAt)];
  const hostName = host?.name ?? thread.host?.name;
  if (ctx.hostsById.size >= 2 && hostName !== undefined) timeTitle.push(t.timeHost(hostName));
  const ownMenu = ctx.compact && target === undefined;
  const buttonSize = ctx.compact ? "size-8" : undefined;
  const thenFold = (act: (button: HTMLElement) => void) => (button: HTMLElement) => {
    act(button);
    onActionsOpen(false);
  };
  const stopButton =
    (thread.servers ?? 0) > 0 && !archived ? (
      <IconButton label={t.stopServer} tip={t.stopServer} icon={Square} className={buttonSize} onClick={thenFold(() => ctx.actions.stopServer(thread.id))} />
    ) : null;
  const actionButtons = archived ? (
    <IconButton label={t.unarchive} tip={t.tipUnarchive} icon={Undo2} className={buttonSize} onClick={thenFold(() => ctx.actions.unarchive(thread.id))} />
  ) : (
    <>
      {stopButton}
      {state !== "postponed" ? (
        <IconButton label={t.postpone} tip={t.tipPostpone} icon={Clock} className={buttonSize} onClick={thenFold(() => ctx.actions.postpone(thread.id))} />
      ) : null}
      {state === "postponed" ? (
        <IconButton label={t.unpostpone} tip={t.tipUnpostpone} icon={Undo2} className={buttonSize} onClick={thenFold(() => ctx.actions.unpostpone(thread.id))} />
      ) : null}
      {canClose(thread, state) ? (
        <IconButton
          label={t.close}
          tip={t.tipClose}
          icon={Check}
          className={buttonSize}
          onClick={thenFold((button) => withFocusHandoff(button, () => ctx.actions.close(thread.id)))}
        />
      ) : null}
      <IconButton
        label={t.archive}
        tip={t.tipArchive}
        icon={Archive}
        className={buttonSize}
        onClick={thenFold((button) => withFocusHandoff(button, () => ctx.actions.archive(thread.id)))}
      />
    </>
  );
  const row = (
    <div
      data-bbs-row=""
      data-thread-id={thread.id}
      className={cn(
        "group/row relative flex items-center rounded-md pl-1.5 pr-1",
        color === undefined ? "hover:bg-sidebar-accent" : "bbs-thread-current",
        color !== undefined && ctx.activeStripe && "bbs-thread-stripe",
        open && color === undefined && "bg-sidebar-accent/70",
      )}
      style={color === undefined ? undefined : ({ "--bbs-project": color } as React.CSSProperties)}
    >
      <a
        href={thread.href}
        onClick={(event) => {
          // Cmd-click keeps the link's own address; a plain click must not reach bb's router, which knows only this server.
          if (thread.peer === true && !event.metaKey && !event.ctrlKey) {
            event.preventDefault();
            event.stopPropagation();
            ctx.openOnPeer(thread.id);
          } else ctx.onNavigate();
        }}
        className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-sm text-sidebar-foreground no-underline"
      >
        <StatusIcon state={state} draft={draft} queued={thread.queuedWork} dimmed={dimmed} />
        {(thread.servers ?? 0) > 0 ? (
          <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-sidebar-border/60 px-1 text-[10px] leading-4 text-sidebar-foreground/80">
            <Server aria-hidden="true" className="size-3 shrink-0" />
            {t.server}
          </span>
        ) : null}
        {chip === undefined ? null : <Chip chip={chip} className="size-3.5" />}
        <span className={cn("min-w-0 truncate", draft && "italic", (archived || dimmed) && "text-sidebar-foreground/70")} title={draft ? t.draftUnsent : undefined}>
          {thread.displayTitle}
        </span>
        {statusLabel === null ? null : <span className="sr-only">, {statusLabel}</span>}
        {childCount === undefined ? null : (
          <span className="shrink-0 rounded bg-sidebar-border/70 px-1 text-[10px] leading-4 text-sidebar-foreground/80">{childCount}</span>
        )}
        <span className="flex-1" />
        {ownMenu && actionsOpen ? null : (
          <span
            className={cn(
              "flex shrink-0 items-center gap-1 text-xs text-sidebar-foreground/70",
              hostChip !== undefined && "max-w-[55%]",
              !ctx.compact && "group-hover/row:hidden group-focus-within/row:hidden group-has-[[data-state=open]]/row:hidden",
            )}
          >
            {draft && state !== "done" && state !== "unread" && state !== "postponed" ? (
              <Pencil className="size-3 shrink-0" aria-label={t.draft} />
            ) : null}
            {hostChip === undefined ? null : (
              <span className="inline-flex min-w-0 items-center gap-1 rounded bg-sidebar-border/60 px-1 text-[10px] leading-4 text-sidebar-foreground/80">
                <HostStatusDot status={hostChip.status} />
                <span className="truncate">{shortHostName(hostChip.name, ctx.hostsById.values())}</span>
                {hostChip.status === "disconnected" ? <span className="shrink-0">· {t.hostOffline}</span> : null}
              </span>
            )}
            <span className="shrink-0" title={timeTitle.join("\n")}>{relativeTime(thread.updatedAt, ctx.now, t)}</span>
          </span>
        )}
      </a>
      {ctx.compact ? (
        target === undefined ? (
          <>
            {actionsOpen ? actionButtons : stopButton}
            <button
              type="button"
              aria-label={t.more}
              aria-expanded={actionsOpen}
              className={cn(buttonClass, "ml-1 size-8")}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onActionsOpen(!actionsOpen);
              }}
            >
              <Ellipsis className="size-4" aria-hidden="true" />
            </button>
          </>
        ) : (
          <>
            {stopButton}
            <ThreadActionsMenu
              thread={target}
              side="bottom"
              align="end"
              trigger={(props) => (
                <button type="button" aria-label={t.more} {...props} className={cn(props.className, buttonClass, "ml-1 size-8")}>
                  <Ellipsis className="size-4" aria-hidden="true" />
                </button>
              )}
            />
          </>
        )
      ) : (
        // Collapsed to zero width until hover or focus, but never display:none: Tab must reach the buttons.
        <div
          className={cn(
            "flex max-w-0 shrink-0 items-center gap-0.5 overflow-hidden opacity-0",
            "group-hover/row:max-w-[200px] group-hover/row:opacity-100",
            "group-focus-within/row:max-w-[200px] group-focus-within/row:opacity-100",
            "has-[[data-state=open]]:max-w-[200px] has-[[data-state=open]]:opacity-100",
          )}
        >
          {actionButtons}
          {archived || target === undefined ? null : (
            <ThreadActionsMenu
              thread={target}
              side="bottom"
              align="end"
              trigger={(props) => (
                <Tip label={t.tipMore}>
                  <button type="button" aria-label={t.more} {...props} className={cn(props.className, buttonClass)}>
                    <Ellipsis className="size-3.5" aria-hidden="true" />
                  </button>
                </Tip>
              )}
            />
          )}
        </div>
      )}
    </div>
  );
  const withMenu = target === undefined ? row : <ThreadActionsContextMenu thread={target}>{row}</ThreadActionsContextMenu>;
  return (
    <div className="flex items-center" style={{ paddingLeft: depth === 0 ? 0 : 2 }}>
      <span className="flex w-3 shrink-0 justify-center">
        {childCount === undefined ? null : (
          <Tip label={childrenOpen ? t.collapseChildren : t.expandChildren}>
            <button
              type="button"
              aria-expanded={childrenOpen}
              aria-label={childrenOpen ? t.collapseChildren : t.expandChildren}
              // Touch: a 32 px target around the 12 px glyph; the negative margin keeps the layout.
              className={cn(
                "flex items-center justify-center text-sidebar-foreground/70 hover:text-sidebar-foreground",
                ctx.compact ? "-mx-2.5 size-8" : "size-3",
              )}
              onClick={() => onToggleChildren(thread.id)}
            >
              {childrenOpen ? <ChevronDown className="size-3" aria-hidden="true" /> : <ChevronRight className="size-3" aria-hidden="true" />}
            </button>
          </Tip>
        )}
      </span>
      <div className="min-w-0 flex-1">{withMenu}</div>
    </div>
  );
}

function ThreadRowView(props: ThreadRowProps) {
  const [actionsOpen, setActionsOpen] = useState(false);
  return <ThreadRowLayout {...props} actionsOpen={actionsOpen} onActionsOpen={setActionsOpen} />;
}

/** Memoised: with a stable `ctx`, typing in the filter does not re-render rows whose thread, state and chip are unchanged. */
export const ThreadRow = memo(ThreadRowView);

/** A thread inside a project's tree; children nest under a guide line. */
export const TreeRow = memo(function TreeRow({ node, ctx }: { node: TreeNode; ctx: RowContext }) {
  const open = useChildrenOpen(node.thread.id);
  return (
    <div>
      <ThreadRow
        thread={node.thread}
        state={node.state}
        ctx={ctx}
        childCount={node.children.length > 0 ? node.children.length : undefined}
      />
      {open && node.children.length > 0 ? (
        <div className={childrenClass}>
          {node.children.map((child) => (
            <TreeRow key={child.thread.id} node={child} ctx={ctx} />
          ))}
        </div>
      ) : null}
    </div>
  );
}, (before, after) => before.ctx === after.ctx && sameNode(before.node, after.node));

import { useLimits } from "../hooks/useLimits.ts";
import { useT } from "../hooks/useT.ts";
import type { ThreadLike, TreeNode } from "../lib/model.ts";
import { ProjectGroup } from "./project-group.tsx";
import { SidebarStyles, levelVars } from "./styles.tsx";
import type { RowContext } from "./thread-row.tsx";

const PROJECT = { id: "preview", name: "" };
const COLOR = "#2563eb";
const OPEN_ID = "preview-open";
const noop = () => {};
const actions: RowContext["actions"] = { postpone: noop, unpostpone: noop, close: noop, archive: noop, unarchive: noop, styleProject: noop, stopServer: noop };

/** A project and its open thread, drawn by the sidebar's own components, so the sample follows the highlight settings as the list does. The levels are those on the sliders, saved or not. */
export function HighlightPreview({ projectLevel, threadLevel }: { projectLevel: number; threadLevel: number }) {
  const t = useT();
  const { highlightCurrentThread, highlightStripe } = useLimits();
  const now = Date.now();
  const node = (id: string, displayTitle: string): TreeNode => {
    const thread: ThreadLike = {
      id, displayTitle, projectId: PROJECT.id, parentThreadId: null, latestAttentionAt: now, queuedWork: "none", href: "#", status: "idle",
      hasPendingInteraction: false, indicator: "none", activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 0 },
      isUnread: false, isArchived: false, host: null, createdAt: now, updatedAt: now,
    };
    return { thread, state: "done", children: [] };
  };
  const rows = [node(OPEN_ID, t.settingsPreviewOpen), node("preview-other", t.settingsPreviewOther)];
  const ctx: RowContext = {
    now, activeThreadId: OPEN_ID, activeColor: highlightCurrentThread ? COLOR : undefined, activeStripe: highlightStripe, drafts: new Set(), targetOf: () => undefined, actions,
    onNavigate: noop, openOnPeer: noop, compact: false, hostsById: new Map(), primaryHostId: null, hostScope: null,
  };
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{t.settingsPreview}</span>
      {/* `inert`: a picture, not a list to click or tab through. Not `.bbs-root`: that class marks the sidebar list, and other plugins restyle it. */}
      <div inert style={levelVars(projectLevel, threadLevel)} className="bbs-preview rounded-md border border-input bg-sidebar p-1 text-sidebar-foreground">
        <SidebarStyles />
        <ProjectGroup
          section={{ project: { ...PROJECT, name: t.settingsPreviewProject }, pinned: false, count: rows.length, rows, hidden: [], rootIds: rows.map((row) => row.thread.id) }}
          chip={{ icon: "Rocket", color: COLOR }}
          expanded
          hasOpenThread
          reorderDisabled
          ctx={ctx}
          onToggleExpanded={noop}
          onNewThread={noop}
          onTogglePinned={noop}
          onStyle={noop}
          onMoveThread={noop}
          onToggleHidden={noop}
        />
      </div>
    </div>
  );
}

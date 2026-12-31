import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SquarePen } from "lucide-react";
import { toast } from "sonner";
import { experimental_useRpcMutation, experimental_useSidebarThreads, useBbNavigate, useSidebarThreadDraftIds } from "@get-bb/plugin-sdk/app";
import type { PluginThreadActionTarget, PluginThreadListProps } from "@get-bb/plugin-sdk/app";
import { rpcContract } from "../lib/contract.ts";
import { createThreadOps } from "../hooks/thread-ops.ts";
import { usePrefs } from "../hooks/usePrefs.ts";
import { useOpenOnPeer, usePeer, usePeerPolling, useThreadsApi } from "../hooks/usePeer.ts";
import { useBackground } from "../hooks/useBackground.ts";
import { useHosts } from "../hooks/useHosts.ts";
import { countHostThreads, offlineHostBanner, orderHosts, resolveHostScope, sameHosts, scopeThreads, shortHostName } from "../lib/hosts.ts";
import type { Host, HostCounts } from "../lib/hosts.ts";
import type { Dict } from "../lib/i18n.ts";
import { useLimits } from "../hooks/useLimits.ts";
import { useT } from "../hooks/useT.ts";
import { containsThread, inboxSections, moveProject, moveThread, projectChips, toggleExpanded, toggleHidden, togglePinned, visibleSections } from "../lib/model.ts";
import type { ProjectChip, ProjectSection, SectionId, SectionItem, SidebarPrefs, ThreadLike, TreeNode } from "../lib/model.ts";
import { liveStates, useKeptThread } from "../lib/kept-store.ts";
import { PEER_PERSONAL, aliasHost, mergeHosts, mergeProjects, peerRows } from "../lib/peer.ts";
import { isTypingTarget, listKeyAction, stepIndex } from "../lib/nav.ts";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { ProjectGroup } from "./project-group.tsx";
import { HostStatusDot, SidebarStyles } from "./styles.tsx";
import { requestStyle } from "../lib/style-store.ts";
import { Chip } from "./chip.tsx";
import { CollapsibleSection } from "./collapsible-section.tsx";
import { CappedRows } from "./more-row.tsx";
import { Reorderable } from "./reorderable.tsx";
import { ThreadRow, TreeRow, withFocusHandoff } from "./thread-row.tsx";
import { revealThread, setArchiveView, setHostScope, useArchiveView, useHostScope } from "../lib/view-store.ts";
import type { RowActions, RowContext } from "./thread-row.tsx";
import { GroupedRows } from "./working-rows.tsx";

// Archived threads are subscribed only while the archive view is open: the host's archive query costs a request and memory.
const ACTIVE_ONLY = ["active"] as const;
const ACTIVE_AND_ARCHIVED = ["active", "archived"] as const;
const TICK_MS = 60_000;
const FILTER_DEBOUNCE_MS = 150;

const hostTabClass = "flex items-center justify-center gap-1 rounded-md px-1.5 py-1 text-xs text-sidebar-foreground/70 hover:text-sidebar-foreground aria-pressed:bg-sidebar aria-pressed:text-sidebar-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-sidebar-ring";
const hostCountClass = "shrink-0 font-medium tabular-nums text-[var(--bbs-needs)]";

function HostTabs({ hosts, scope, totalAttention, counts, onPick, t }: {
  hosts: readonly Host[];
  scope: string | null;
  totalAttention: number;
  counts: ReadonlyMap<string | null, HostCounts>;
  onPick: (hostId: string) => void;
  t: Dict;
}) {
  return (
    <div role="group" aria-label={t.hostScope} className="mx-2 mt-1 flex shrink-0 gap-0.5 overflow-x-auto rounded-lg bg-sidebar-accent p-0.5">
      <button type="button" aria-pressed={scope === null} onClick={() => setHostScope(null)} className={cn(hostTabClass, "shrink-0")}>
        {t.hostAll}
        {totalAttention > 0 ? <span className={hostCountClass}>{totalAttention}</span> : null}
      </button>
      {hosts.map((host) => {
        const count = counts.get(host.id);
        const attention = count?.attention ?? 0;
        const status = host.status === "connected" ? t.hostOnline : t.hostOffline;
        return (
          <button
            key={host.id}
            type="button"
            aria-pressed={scope === host.id}
            onClick={() => onPick(host.id)}
            title={`${host.name} · ${status} · ${t.hostWorking(count?.working ?? 0)}`}
            className={cn(hostTabClass, "min-w-16 flex-1")}
          >
            <HostStatusDot status={host.status} />
            <span className="min-w-0 truncate">{shortHostName(host.name, hosts)}</span>
            {attention > 0 ? <span className={hostCountClass}>{attention}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/** The threads of an open project in the archive view. */
export function ArchivedRows({ rows, ctx }: { rows: readonly TreeNode[]; ctx: RowContext }) {
  const { projectVisible } = useLimits();
  return (
    <div className="pl-3">
      <CappedRows
        items={rows}
        visible={projectVisible}
        keep={(node) => containsThread(node, ctx.activeThreadId)}
        render={(node) => <TreeRow key={node.thread.id} node={node} ctx={ctx} />}
      />
    </div>
  );
}

export function SidebarList({ activeThreadId, onNavigate, isCompactViewport }: PluginThreadListProps) {
  const { prefs, error: prefsError, update } = usePrefs();
  const t = useT();
  const { projectVisible, recentVisible, collapsed, highlightCurrentThread, highlightStripe, highlightStrength, threadHighlightStrength } = useLimits();
  const sdk = useThreadsApi();
  usePeerPolling();
  const { peer, loading: peerLoading } = usePeer();
  const openOnPeer = useOpenOnPeer(peer);
  const openThreadOnPeer = useCallback((threadId: string) => void openOnPeer({ threadId }), [openOnPeer]);
  /** A laptop's tab moves the whole window to that laptop, so new threads, projects and folders are its own. Without a link it only filters the list. */
  const pickHost = (hostId: string) => {
    if (hostId === peer?.hostId && openOnPeer({}, true)) return;
    setHostScope(hostId);
  };
  const navigate = useBbNavigate();
  const newThreadIn = (projectId: string) => {
    if (peer?.projects.some((project) => project.id === projectId) === true) return void openOnPeer({ projectId });
    navigate.toCompose({ projectId, focusPrompt: true });
    onNavigate();
  };
  // The field answers at once; the list filters 150 ms after the last keystroke.
  const [filterInput, setFilterInput] = useState("");
  const [filter, setFilter] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setFilter(filterInput), FILTER_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [filterInput]);
  const [actionError, setActionError] = useState<string | null>(null);
  const archiveView = useArchiveView();
  const selectedHostId = useHostScope();
  const { data: hostData, error: hostsError } = useHosts();
  const primaryHostId = hostData?.primaryHostId ?? null;
  // Every row depends on this list: it stays the same object while it shows the same.
  const hostsRef = useRef<readonly Host[]>([]);
  hostsRef.current = useMemo(() => {
    const next = hostData === null ? [] : orderHosts(mergeHosts(hostData.hosts, peer), peer === null ? hostData.primaryHostId : null);
    return sameHosts(hostsRef.current, next) ? hostsRef.current : next;
  }, [hostData, peer]);
  const hosts = hostsRef.current;
  const hostsById = useMemo(() => new Map(hosts.map((host) => [host.id, host])), [hosts]);
  const hostScope = resolveHostScope(hostsById, selectedHostId);
  useEffect(() => {
    if (hostData !== null && hostScope !== selectedHostId) setHostScope(hostScope);
  }, [hostData, hostScope, selectedHostId]);
  // The user's toggles for this session, by section id; an untouched section uses its default.
  const [sectionToggled, setSectionToggled] = useState<Readonly<Record<string, boolean>>>({});
  const [archiveExpanded, setArchiveExpanded] = useState<ReadonlySet<string>>(new Set());
  const [now, setNow] = useState(() => Date.now());
  const data = experimental_useSidebarThreads({ experimental_lifecycles: archiveView ? ACTIVE_AND_ARCHIVED : ACTIVE_ONLY });
  const counted = useBackground(data.threads);
  const ownThreads = useMemo(() => counted.filter((thread) => !thread.isHidden), [counted]);
  const primaryHost = primaryHostId === null ? undefined : hostsById.get(primaryHostId);
  // Apart from `threads`: the second laptop's rows keep their objects when only this server's threads change.
  const peerThreads = useMemo(() => (peer === null ? [] : peerRows(peer, primaryHost)), [peer, primaryHost]);
  const threads: readonly ThreadLike[] = useMemo(
    () => (peer === null ? ownThreads : [...aliasHost<ThreadLike>(ownThreads, peer), ...peerThreads]),
    [ownThreads, peer, peerThreads],
  );
  const projects = useMemo(() => mergeProjects(data.projects, peer), [data.projects, peer]);
  const draftIds = useSidebarThreadDraftIds();
  // bb's thread menu takes a narrower target than a sidebar thread (as bb's own thread list maps it).
  // An open thread menu closes when its `thread` object changes, and the list updates every few seconds:
  // an unchanged thread keeps the same target object.
  const targetCache = useRef(new Map<string, PluginThreadActionTarget>());
  targetCache.current = useMemo(() => {
    const next = new Map<string, PluginThreadActionTarget>();
    // Only this server's threads: bb's menu cannot act on the second laptop's.
    for (const thread of ownThreads) {
      const fresh: PluginThreadActionTarget = {
        id: thread.id,
        projectId: thread.projectId,
        parentThreadId: thread.parentThreadId,
        parentNotifications: thread.parentNotifications,
        archivedAt: thread.archivedAt,
        pinnedAt: thread.pinnedAt,
        sectionId: thread.sectionId,
        isUnread: thread.isUnread,
        status: thread.status,
        environment: thread.environment?.id == null ? null : { id: thread.environment.id, path: thread.environment.path },
      };
      const old = targetCache.current.get(thread.id);
      next.set(thread.id, old !== undefined && JSON.stringify(old) === JSON.stringify(fresh) ? old : fresh);
    }
    return next;
  }, [ownThreads]);
  const targetOf = useCallback((id: string) => targetCache.current.get(id), []);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const run = useCallback((work: Promise<unknown>) => {
    work.then(
      () => setActionError(null),
      (cause: unknown) => setActionError(cause instanceof Error ? cause.message : String(cause)),
    );
  }, []);

  const prefsRef = useRef<SidebarPrefs | null>(null);
  prefsRef.current = prefs;

  // Marks use the thread's own `latestAttentionAt` (server time), so actions need the row, not the client clock.
  const threadById = useMemo(() => new Map(threads.map((thread) => [thread.id, thread])), [threads]);
  const threadByIdRef = useRef(threadById);
  threadByIdRef.current = threadById;
  useEffect(() => revealThread(activeThreadId, threadById), [activeThreadId, threadById]);

  const stopServer = experimental_useRpcMutation({ contract: rpcContract, method: "server_stop" });
  const actions: RowActions = useMemo(
    () => ({
      ...createThreadOps({ sdk, update, thread: (id) => threadByIdRef.current.get(id), prefs: () => prefsRef.current, t, report: run }),
      styleProject: (projectId) => requestStyle(projectId),
      stopServer: (id) => {
        const toastId = toast.loading(t.serverStopping);
        stopServer.mutate({ threadId: id }).then(
          ({ stopped, exited }) => {
            if (stopped === 0) toast.info(t.serverNoneRunning, { id: toastId });
            else if (exited) toast.success(t.serverStopped, { id: toastId });
            else toast.error(t.serverStillRunning, { id: toastId });
          },
          (cause: unknown) => toast.error(cause instanceof Error ? cause.message : String(cause), { id: toastId }),
        );
      },
    }),
    [sdk, update, run, t, stopServer.mutate],
  );

  const states = useMemo(
    () => (prefs === null || data.status === "loading" ? null : liveStates(threads, prefs, now)),
    [threads, prefs, data.status, now],
  );
  const kept = useKeptThread(states, activeThreadId, data.status === "ready");
  const scopedThreads = useMemo(() => scopeThreads(threads, hostScope, primaryHostId), [threads, hostScope, primaryHostId]);
  const sections = useMemo(
    () => (prefs === null ? null : inboxSections(scopedThreads, projects, prefs, filter, draftIds, now, projectVisible, kept)),
    [scopedThreads, projects, prefs, filter, draftIds, now, projectVisible, kept],
  );
  const multipleHosts = hosts.length >= 2;
  const hostCounts = useMemo(
    () => (prefs === null || !multipleHosts ? null : countHostThreads(threads, primaryHostId, prefs, now)),
    [threads, multipleHosts, primaryHostId, prefs, now],
  );
  const chips = useMemo(() => (prefs === null ? null : projectChips(projects, prefs)), [projects, prefs]);
  const activeProjectId = activeThreadId === null ? undefined : threadById.get(activeThreadId)?.projectId;
  const activeColor = highlightCurrentThread && activeProjectId !== undefined ? chips?.get(activeProjectId)?.color : undefined;
  // Stable between renders that change nothing a row shows, so memoised rows skip typing in the filter.
  const ctx: RowContext = useMemo(
    () => ({ now, activeThreadId, activeColor, activeStripe: highlightStripe, drafts: draftIds, targetOf, actions, onNavigate, openOnPeer: openThreadOnPeer, compact: isCompactViewport, hostsById, primaryHostId, hostScope }),
    [now, activeThreadId, activeColor, highlightStripe, draftIds, targetOf, actions, onNavigate, openThreadOnPeer, isCompactViewport, hostsById, primaryHostId, hostScope],
  );

  // The machine tabs depend on both answers; coming after the list they would push it down.
  // Only the first show waits: a retry after an error must not take the list away.
  const shown = useRef(false);
  const tabsPending = !shown.current && (peerLoading || (hostData === null && hostsError === null));

  if (prefs === null || sections === null || chips === null || data.status === "loading" || tabsPending) {
    return (
      <div className="bbs-root p-3 text-sm text-sidebar-foreground/70" role="status">
        <SidebarStyles />
        {prefsError ?? t.loading}
      </div>
    );
  }

  shown.current = true;

  const error = actionError ?? prefsError ?? (data.status === "error" ? t.loadFailed : hostsError);
  const archivedPaging = data.experimental_archived;
  const filtering = filter.trim() !== "";
  const sectionDefault = (id: SectionId) => !collapsed[id];
  const sectionOpen = (id: SectionId) => sectionToggled[id] ?? sectionDefault(id);
  const sectionProps = (id: SectionId, title: string, count?: number) => ({
    title,
    count,
    open: filtering || sectionOpen(id),
    onToggle: () => setSectionToggled((prev) => ({ ...prev, [id]: !(prev[id] ?? sectionDefault(id)) })),
  });
  // From the full list: the filter and the machine tabs must not take the highlight away.
  const openThread = activeThreadId === null ? undefined : threadById.get(activeThreadId);
  const openProjectId = openThread?.isArchived === false ? openThread.projectId : undefined;
  const chipOf = (projectId: string) => chips.get(projectId);
  /** Native drag needs a mouse. A list filtered by text or host would drop the ranks of threads outside the filter. */
  const reorderOff = filtering || hostScope !== null || isCompactViewport;
  const offlineHost = offlineHostBanner(hostsById, hostScope);
  const flatRows = (items: SectionItem[]) => (
    <CappedRows
      items={items}
      render={(item) => <ThreadRow key={item.thread.id} thread={item.thread} state={item.state} chip={chipOf(item.project.id)} ctx={ctx} />}
    />
  );
  const projectGroup = (section: ProjectSection, hidden: boolean) => (
    <ProjectGroup
      key={section.project.id}
      section={section}
      reorderDisabled={reorderOff}
      chip={chips.get(section.project.id) as ProjectChip}
      expanded={filtering || prefs.expanded.includes(section.project.id)}
      hasOpenThread={section.project.id === openProjectId}
      ctx={ctx}
      hidden={hidden}
      onToggleHidden={() => update((p) => toggleHidden(p, section.project.id))}
      onToggleExpanded={() => update((p) => toggleExpanded(p, section.project.id))}
      onNewThread={() => newThreadIn(section.project.id)}
      onTogglePinned={() => update((p) => togglePinned(p, section.project.id))}
      onStyle={() => requestStyle(section.project.id)}
      onMoveThread={(id, beforeId) => update((p) => moveThread(p, section.project.id, section.rootIds, id, beforeId))}
    />
  );
  const drafts: SectionItem[] = sections.drafts;
  const pinnedIds = sections.projects.filter((s) => s.pinned).map((s) => s.project.id);
  const regularIds = sections.projects.filter((s) => !s.pinned).map((s) => s.project.id);

  /** Null: nothing in the section now. */
  const sectionViews: Record<SectionId, React.ReactNode> = {
    waiting: sections.waiting.length > 0 ? (
      <CollapsibleSection key="waiting" {...sectionProps("waiting", t.sectionWaiting, sections.waiting.length)}>
        <GroupedRows section="waiting" nodes={sections.waitingTree} chips={chips} ctx={ctx} unfold={filtering} />
      </CollapsibleSection>
    ) : null,
    drafts: drafts.length > 0 ? (
      <CollapsibleSection key="drafts" {...sectionProps("drafts", t.sectionDrafts, drafts.length)}>
        {flatRows(drafts)}
      </CollapsibleSection>
    ) : null,
    working: sections.working.length > 0 ? (
      <CollapsibleSection key="working" {...sectionProps("working", t.sectionWorking, sections.working.length)}>
        <GroupedRows section="working" nodes={sections.workingTree} chips={chips} ctx={ctx} unfold={filtering} />
      </CollapsibleSection>
    ) : null,
    servers: sections.servers.length > 0 ? (
      <CollapsibleSection key="servers" {...sectionProps("servers", t.sectionServers, sections.servers.length)}>
        {flatRows(sections.servers)}
      </CollapsibleSection>
    ) : null,
    recent: sections.recent.length > 0 ? (
      <CollapsibleSection key="recent" {...sectionProps("recent", t.sectionRecent, sections.recent.length)}>
        <CappedRows
          items={sections.recent}
          visible={recentVisible}
          render={(item) => <ThreadRow key={item.thread.id} thread={item.thread} state={item.state} chip={chipOf(item.project.id)} ctx={ctx} />}
        />
      </CollapsibleSection>
    ) : null,
    projects: sections.projects.length > 0 ? (
      <CollapsibleSection key="projects" {...sectionProps("projects", t.sectionProjects)}>
        {sections.projects.map((section) => {
          const group = section.pinned ? pinnedIds : regularIds;
          return (
          <Reorderable
            key={section.project.id}
            kind="project"
            disabled={reorderOff}
            group={section.pinned ? "pinned" : "regular"}
            id={section.project.id}
            ids={group}
            onMove={(id, beforeId) => update((p) => moveProject(p, group, id, beforeId))}
          >
          {projectGroup(section, false)}
          </Reorderable>
          );
        })}
      </CollapsibleSection>
    ) : null,
    hidden: sections.hiddenProjects.length > 0 ? (
      <CollapsibleSection key="hidden" {...sectionProps("hidden", t.sectionHidden, sections.hiddenProjects.length)}>
        {sections.hiddenProjects.map((section) => projectGroup(section, true))}
      </CollapsibleSection>
    ) : null,
  };
  const shownSections = visibleSections(prefs);
  const nothing = shownSections.every((id) => sectionViews[id] === null);
  const nothingText = Object.values(sectionViews).some((view) => view !== null) ? t.onlyHiddenSections : filtering ? t.nothingFound : t.emptyInbox;

  // Arrows and J/K move between rows, E closes, H postpones; Enter is the focused link's own. Never in a text field.
  const onListKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (isTypingTarget(target)) return;
    const action = listKeyAction(event.key, event.code);
    if (action === null) return;
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-bbs-row]"));
    const current = rows.findIndex((row) => row.contains(target));
    // Only from a focused row: elsewhere the keys keep their normal meaning (scrolling, menus in portals).
    if (current < 0) return;
    const row = rows[current] as HTMLElement;
    if (action === "next" || action === "prev") {
      event.preventDefault();
      rows[stepIndex(rows.length, current, action)]?.querySelector<HTMLElement>("a")?.focus();
      return;
    }
    const id = row.dataset.threadId;
    if (archiveView || id === undefined) return;
    event.preventDefault();
    withFocusHandoff(row, () => (action === "close" ? actions.close(id) : actions.postpone(id)));
  };

  return (
    <div data-highlight={highlightStrength} data-thread-highlight={threadHighlightStrength} className="bbs-root flex min-h-0 flex-1 flex-col text-sidebar-foreground">
      <SidebarStyles />
      {hostCounts === null ? null : (
        <HostTabs hosts={hosts} scope={hostScope} totalAttention={hostCounts.totalAttention} counts={hostCounts.byHost} onPick={pickHost} t={t} />
      )}
      {peer !== null && peer.online && hostScope === peer.hostId ? (
        <button
          type="button"
          onClick={() => openOnPeer({ projectId: PEER_PERSONAL })}
          className="mx-2 mt-1 flex items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-sidebar-accent"
        >
          <SquarePen className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 truncate">{t.peerNewThread(shortHostName(peer.name, hosts))}</span>
        </button>
      ) : null}
      <div className="px-2 pb-1 pt-1">
        <Input
          value={filterInput}
          onChange={(event) => setFilterInput(event.target.value)}
          placeholder={t.filterPlaceholder}
          aria-label={t.filterLabel}
          className="h-7 text-sm"
        />
      </div>
      {offlineHost === undefined ? null : (
        <p role="status" className="mx-2 mb-1 rounded-md border border-[var(--bbs-failed)]/30 bg-[var(--bbs-failed)]/10 px-2 py-1 text-xs">
          {t.hostOfflineBanner(offlineHost.name, offlineHost.lastSeenAt, hostCounts?.byHost.get(offlineHost.id)?.working ?? 0)}
        </p>
      )}
      {error === null ? null : (
        <p role="alert" className="px-3 py-1 text-xs text-destructive">
          {error}
        </p>
      )}
      {archiveView ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-1" onKeyDown={onListKey}>
          <div className="flex items-center justify-between px-2 pt-1">
            <h3 className="text-xs font-medium text-sidebar-foreground/70">{t.sectionArchive}</h3>
            <button
              type="button"
              onClick={() => setArchiveView(false)}
              className="py-1 text-xs text-sidebar-foreground/70 hover:text-sidebar-foreground"
            >
              {t.back}
            </button>
          </div>
          {sections.archivedProjects.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs text-sidebar-foreground/70">{t.archiveEmpty}</p>
          ) : null}
          {sections.archivedProjects.map((entry) => {
            const open = filtering || archiveExpanded.has(entry.project.id);
            const chip = chips.get(entry.project.id);
            return (
              <section key={entry.project.id}>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() =>
                    setArchiveExpanded((prev) => {
                      const next = new Set(prev);
                      if (next.has(entry.project.id)) next.delete(entry.project.id);
                      else next.add(entry.project.id);
                      return next;
                    })
                  }
                  className="flex w-full items-center gap-2 rounded-md py-1 pl-2 pr-1 text-left text-sm text-sidebar-foreground hover:bg-sidebar-accent"
                >
                  {chip === undefined ? null : <Chip chip={chip} className="size-4" />}
                  <span className="min-w-0 flex-1 truncate">{entry.project.name}</span>
                  <span className="shrink-0 text-xs text-sidebar-foreground/70">{entry.count}</span>
                </button>
                {open ? <ArchivedRows rows={entry.rows} ctx={ctx} /> : null}
              </section>
            );
          })}
          {archivedPaging !== null && archivedPaging.hasNextPage ? (
            <button
              type="button"
              disabled={archivedPaging.isFetchingNextPage}
              className="px-3 py-1 text-left text-xs text-sidebar-foreground/70 hover:text-sidebar-foreground"
              onClick={() => run(archivedPaging.fetchNextPage())}
            >
              {t.loadMore}
            </button>
          ) : null}
        </div>
      ) : (
      <div className="min-h-0 flex-1 overflow-y-auto px-1" onKeyDown={onListKey}>
        {shownSections.map((id) => sectionViews[id])}
        {nothing ? (
          <p className="px-3 py-4 text-center text-xs text-sidebar-foreground/70">{nothingText}</p>
        ) : null}
      </div>
      )}
    </div>
  );
}

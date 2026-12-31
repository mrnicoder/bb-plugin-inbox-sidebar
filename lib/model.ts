// Pure model of the sidebar: thread state, inbox sections, ordering, filter,
// project chip. No React, no SDK runtime: the UI feeds it plain data.

import type { Dict } from "./i18n.ts";

export type ThreadState = "needs" | "failed" | "working" | "unread" | "postponed" | "done";

/** Defaults of the number settings: the list limits and the two highlight levels; the plugin settings override them (see server.ts, hooks/useLimits.ts). */
export const LIMIT_DEFAULTS = { projectVisible: 3, waitingVisible: 10, workingVisible: 10, sectionVisible: 10, moreStep: 10, recentVisible: 5, highlightProjectLevel: 16, highlightThreadLevel: 9 } as const;
export type LimitKey = keyof typeof LIMIT_DEFAULTS;
/** The collapsible sections of the list, in display order; each has the plugin setting `<id>Collapsed`. */
export const SECTION_IDS = ["waiting", "drafts", "working", "servers", "recent", "projects", "hidden"] as const;
export type SectionId = (typeof SECTION_IDS)[number];
export type CollapsedKey = `${SectionId}Collapsed`;
/** «Недавние» and «Скрытые» start collapsed; the plugin settings override this. */
export const SECTION_COLLAPSED_DEFAULTS: Readonly<Record<SectionId, boolean>> = {
  waiting: false,
  drafts: false,
  working: false,
  servers: false,
  recent: true,
  projects: false,
  hidden: true,
};
/** The dictionary key of a section's own title. */
export const SECTION_TITLE_KEYS = {
  waiting: "sectionWaiting",
  drafts: "sectionDrafts",
  working: "sectionWorking",
  servers: "sectionServers",
  recent: "sectionRecent",
  projects: "sectionProjects",
  hidden: "sectionHidden",
} as const satisfies Record<SectionId, keyof Dict>;
export const collapsedKey = (id: SectionId): CollapsedKey => `${id}Collapsed`;
/** Whether a section starts collapsed: the stored setting when it is a boolean, else the default. */
export function sectionCollapsed(values: Readonly<Record<string, unknown>> | null | undefined, id: SectionId): boolean {
  const value = values?.[collapsedKey(id)];
  return typeof value === "boolean" ? value : SECTION_COLLAPSED_DEFAULTS[id];
}
/**
 * Allowed integer range per number setting. `projectVisible`: done threads shown per expanded project, and archived ones per project of the archive, before «Ещё N»;
 * `waitingVisible`, `workingVisible`: rows of «Ждут тебя» and of «Работают» before «Ещё N»;
 * `sectionVisible`: rows of «Черновики» and of «Серверы» before «Ещё N»; `moreStep`: rows each «Ещё N» click reveals;
 * `recentVisible`: rows of «Недавние» before «Ещё N»;
 * `highlightProjectLevel`, `highlightThreadLevel`: tint of the current project and of the open thread, in percent of the project colour (light theme; see styles.tsx).
 */
export const LIMIT_RANGES: Readonly<Record<LimitKey, { min: number; max: number }>> = {
  projectVisible: { min: 0, max: 50 },
  waitingVisible: { min: 1, max: 200 },
  workingVisible: { min: 1, max: 200 },
  sectionVisible: { min: 1, max: 200 },
  moreStep: { min: 1, max: 200 },
  recentVisible: { min: 1, max: 200 },
  highlightProjectLevel: { min: 2, max: 40 },
  highlightThreadLevel: { min: 2, max: 40 },
};

/** The fields of bb's PluginSidebarThread this model reads. */
export interface ThreadLike {
  id: string;
  projectId: string;
  parentThreadId: string | null;
  displayTitle: string;
  /** Last event that needs the user's attention; reading the thread does not move it. */
  latestAttentionAt: number;
  /** A message waits in bb's queue ("waiting") or failed to send ("failed"). */
  queuedWork: string;
  href: string;
  status: string;
  hasPendingInteraction: boolean;
  indicator: string;
  /** Live background work; counted even when `indicator` shows unread instead. */
  activity: { workflows: number; backgroundAgents: number; backgroundCommands: number };
  /** Running shell-task servers (open TCP port); not background work. Set by `withBackground`. */
  servers?: number;
  isUnread: boolean;
  isArchived: boolean;
  host: { id: string; name: string } | null;
  /** Lives on the second laptop's own server; see lib/peer.ts. */
  peer?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectLike {
  id: string;
  name: string;
}

export interface ProjectStyle {
  /** Icon name from PROJECT_ICONS; absent = automatic distinct icon. */
  icon?: string;
  /** Colour from PROJECT_SWATCHES; absent = hash of the name. */
  color?: string;
}

/** «Позже» mark. `at` is the thread's `latestAttentionAt` the user saw (server time); `until` is epoch ms or null = until the agent writes again. */
export interface Postponed {
  at: number;
  until: number | null;
}

/** Synced plugin state (server KV). */
export interface SidebarPrefs {
  /** threadId -> «Позже» mark. */
  postponed: Record<string, Postponed>;
  /** threadId -> `latestAttentionAt` the user saw when pressing «Закрыть»; hides needs/failed until a newer update. */
  closed: Record<string, number>;
  pinned: string[];
  /** Projects moved to the collapsed «Скрытые» list. */
  hiddenProjects: string[];
  /** Projects the user expanded in the tree; all others are collapsed. */
  expanded: string[];
  projectStyle: Record<string, ProjectStyle>;
  /** Manual project order (pinned and regular mixed; the pinned split comes first). */
  projectOrder: string[];
  /** projectId -> manual order of its root threads. */
  threadOrder: Record<string, string[]>;
  /** Manual order of the list's sections; empty = the default one. */
  sectionOrder: string[];
  /** Sections the user took off the list. */
  hiddenSections: string[];
  /** providerId -> icon the user picked, an id from PROVIDER_ICON_VARIANTS; absent = automatic. */
  providerIcons: Record<string, string>;
}

export const DEFAULT_PREFS: SidebarPrefs = {
  postponed: {},
  closed: {},
  pinned: [],
  hiddenProjects: [],
  expanded: [],
  projectStyle: {},
  projectOrder: [],
  threadOrder: {},
  sectionOrder: [],
  hiddenSections: [],
  providerIcons: {},
};

/** All sections in the user's order; sections the order does not name follow in the default order. */
export function orderedSections(prefs: Pick<SidebarPrefs, "sectionOrder">): SectionId[] {
  const named = prefs.sectionOrder.filter((id): id is SectionId => (SECTION_IDS as readonly string[]).includes(id));
  return [...new Set([...named, ...SECTION_IDS])];
}

/** The sections the list shows, top to bottom. */
export function visibleSections(prefs: Pick<SidebarPrefs, "sectionOrder" | "hiddenSections">): SectionId[] {
  return orderedSections(prefs).filter((id) => !prefs.hiddenSections.includes(id));
}

/** Swaps a section with its neighbour above (-1) or below (1); at the edge nothing changes. */
export function moveSection(prefs: SidebarPrefs, id: SectionId, step: -1 | 1): SidebarPrefs {
  const order = orderedSections(prefs);
  const from = order.indexOf(id);
  const neighbour = order[from + step];
  if (neighbour === undefined) return prefs;
  order[from + step] = id;
  order[from] = neighbour;
  return { ...prefs, sectionOrder: order };
}

/** Running and not waiting for the user: a pending question lives inside a running turn. */
function isWorking(thread: ThreadLike): boolean {
  const waiting = thread.hasPendingInteraction || thread.indicator === "waiting-for-input";
  return !waiting && (isBusyStatus(thread) || isBackgroundIndicator(thread));
}

function isBusyStatus(thread: ThreadLike): boolean {
  return thread.status === "active" || thread.status === "starting" || thread.status === "stopping";
}

/**
 * The turn ended but a background command, subagent or workflow still runs.
 * Counters, not `indicator`: bb shows one indicator and unread wins over background.
 */
function isBackgroundIndicator(thread: ThreadLike): boolean {
  const a = thread.activity;
  return a.backgroundCommands + a.backgroundAgents + a.workflows > 0;
}

/**
 * Live threads with text the user wrote but bb has not sent: a draft, a queued or a failed message. Newest first.
 * `exclude` holds threads another section already shows.
 */
export function unsentThreads<T extends ThreadLike>(threads: readonly T[], draftIds: ReadonlySet<string>, exclude: ReadonlySet<string> = new Set()): T[] {
  return threads
    .filter(
      (thread) =>
        !thread.isArchived &&
        !exclude.has(thread.id) &&
        (draftIds.has(thread.id) || thread.queuedWork === "waiting" || thread.queuedWork === "failed"),
    )
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** `now` is the caller's clock; it only decides whether a `until` has passed. */
export function threadState(thread: ThreadLike, postponed: Postponed | undefined, closedAt: number | undefined, now: number = Date.now()): ThreadState {
  const working = isWorking(thread);
  // «Позже» outlives work and its end: only a new question or error after the mark brings the thread back up.
  const asks = thread.hasPendingInteraction || thread.indicator === "waiting-for-input" || thread.status === "error" || thread.indicator === "unread-error";
  const calledAgain = asks && thread.latestAttentionAt > (postponed?.at ?? Infinity);
  if (postponed !== undefined && (postponed.until === null || now < postponed.until) && !calledAgain && !working) return "postponed";
  if (closedAt !== undefined && thread.latestAttentionAt <= closedAt && !working) return "done";
  if (thread.hasPendingInteraction || thread.indicator === "waiting-for-input") return "needs";
  if (thread.status === "error" || thread.indicator === "unread-error") return "failed";
  if (isBusyStatus(thread) || isBackgroundIndicator(thread)) return "working";
  if (thread.status === "idle" && thread.isUnread) return "unread";
  return "done";
}

/** A thread in a flat section, with its project and state. */
export interface SectionItem {
  thread: ThreadLike;
  project: ProjectLike;
  state: ThreadState;
}

export interface TreeNode {
  thread: ThreadLike;
  state: ThreadState;
  children: TreeNode[];
}

/** The open thread that reading made done; it shows with the state it waited with. See lib/kept-store.ts. */
export interface KeptThread {
  id: string;
  state: "unread" | "failed";
}

/** The node of thread `id` among these or nested under them, at any depth. */
export function findThread(nodes: readonly TreeNode[], id: string | null): TreeNode | undefined {
  for (const node of nodes) {
    const found = node.thread.id === id ? node : findThread(node.children, id);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Whether `id` is this thread or one nested under it, at any depth. */
export function containsThread(node: TreeNode, id: string | null): boolean {
  return findThread([node], id) !== undefined;
}

/** Whether two nodes show the same: nodes are built anew on every update, the threads in them are not. */
export function sameNode(a: TreeNode, b: TreeNode): boolean {
  return (
    a.thread === b.thread &&
    a.state === b.state &&
    a.children.length === b.children.length &&
    a.children.every((child, index) => sameNode(child, b.children[index] as TreeNode))
  );
}

export interface ProjectSection {
  project: ProjectLike;
  pinned: boolean;
  /** Non-archived threads of the project (after the filter). */
  count: number;
  /** The 3 first root threads (any live state), nested children inside. */
  rows: TreeNode[];
  /** Done root threads behind «Ещё N». */
  hidden: TreeNode[];
  /** Every root in tree order. `rows` + `hidden` is not that order: `rows` lifts notable roots over hidden ones. */
  rootIds: string[];
}

/** A project in the archive view: its archived threads as a tree. */
export interface ArchivedProject {
  project: ProjectLike;
  count: number;
  rows: TreeNode[];
}

export interface InboxSections {
  /** needs, failed, unread, postponed — most urgent first; postponed last. */
  waiting: SectionItem[];
  /** The same threads under their parents. A parent that does not wait is there too (its `state` tells), only to head its group. */
  waitingTree: TreeNode[];
  /** working threads. */
  working: SectionItem[];
  /** Like `waitingTree`. */
  workingTree: TreeNode[];
  /** Finished threads that only keep a server running. */
  servers: SectionItem[];
  /** Done threads and everything in `waiting`, each with its own state, latest attention first; also listed in their projects. */
  recent: SectionItem[];
  /** Unsent text (draft, queued or failed message) on threads not shown in `waiting` or `working`. */
  drafts: SectionItem[];
  projects: ProjectSection[];
  /** Projects the user hid, same shape, by name. */
  hiddenProjects: ProjectSection[];
  /** Archived threads, most recent first. */
  archived: SectionItem[];
  /** Projects with archived threads, most recently archived first. */
  archivedProjects: ArchivedProject[];
}

/** Position in a manual order; absent ids get Infinity. */
function rankIn(order: readonly string[] | undefined): (id: string) => number {
  const rank = new Map((order ?? []).map((id, index) => [id, index]));
  return (id) => rank.get(id) ?? Number.POSITIVE_INFINITY;
}

/** Moves `id` right before `beforeId` (null = to the end) within `list`. */
export function reorder(list: readonly string[], id: string, beforeId: string | null): string[] {
  const rest = list.filter((item) => item !== id);
  const at = beforeId === null ? -1 : rest.indexOf(beforeId);
  return at === -1 ? [...rest, id] : [...rest.slice(0, at), id, ...rest.slice(at)];
}

/**
 * Reorders one project group. `group` is the group as shown (pinned or
 * regular); a `beforeId` outside it leaves prefs unchanged.
 */
export function moveProject(prefs: SidebarPrefs, group: readonly string[], id: string, beforeId: string | null): SidebarPrefs {
  if (!group.includes(id) || (beforeId !== null && !group.includes(beforeId))) return prefs;
  const next = reorder(group, id, beforeId);
  return { ...prefs, projectOrder: [...next, ...prefs.projectOrder.filter((item) => !group.includes(item))] };
}

/** Reorders a project's root threads; `roots` are all its roots in tree order (`ProjectSection.rootIds`). */
export function moveThread(prefs: SidebarPrefs, projectId: string, roots: readonly string[], id: string, beforeId: string | null): SidebarPrefs {
  if (id === beforeId || !roots.includes(id) || (beforeId !== null && !roots.includes(beforeId))) return prefs;
  return { ...prefs, threadOrder: { ...prefs.threadOrder, [projectId]: reorder(roots, id, beforeId) } };
}

/** What a capped list shows of `items`; rows from index `end` on are there only because they are kept. */
export type ShowCapped<T> = (items: readonly T[], cap: number) => { rows: readonly T[]; end: number };

/**
 * The root that `moved` goes right before in `rootIds` (null = the end) when it is dropped on the upper or lower half of `target`.
 * A displayed row can stand above roots that come before it in the full order (a lifted waiting one), or past the cap
 * (the open one). Next to such a row a quiet thread could fall behind «Ещё N», so it goes after the nearest
 * displayed row above where `show`, the list's own cap, still displays it.
 */
export function dropBefore(
  section: Pick<ProjectSection, "rows" | "hidden" | "rootIds">,
  show: ShowCapped<TreeNode>,
  drafts: ReadonlySet<string>,
  moved: string,
  target: string,
  half: "before" | "after",
): string | null {
  const { rootIds } = section;
  const all = [...section.rows, ...section.hidden];
  const byId = new Map(all.map((node) => [node.thread.id, node]));
  // It left the project during the drag (an agent archived it): `moveThread` ignores an unknown id.
  if (!byId.has(moved)) return null;
  const now = show(all, section.rows.length);
  const pastCap = now.rows.findIndex((node) => node.thread.id === target) >= now.end;
  const ids = now.rows.map((node) => node.thread.id).filter((id) => id !== moved);
  const outOfPlace = (at: number): boolean => {
    const above = new Set([moved, ...ids.slice(0, at)]);
    return rootIds.slice(0, rootIds.indexOf(ids[at] as string)).some((id) => !above.has(id));
  };
  const displayed = (beforeId: string | null): boolean => {
    const order = beforeId === moved ? rootIds : reorder(rootIds, moved, beforeId);
    // `rows.length` as the limit leaves quiet threads the same room as now.
    const next = splitVisible(order.map((id) => byId.get(id) as TreeNode), drafts, section.rows.length);
    return show([...next.rows, ...next.hidden], next.rows.length).rows.some((node) => node.thread.id === moved);
  };
  const after = (at: number): string | null => rootIds[at < 0 ? 0 : rootIds.indexOf(ids[at] as string) + 1] ?? null;
  let at = ids.indexOf(target);
  if (half === "before" && !pastCap && !outOfPlace(at) && displayed(target)) return target;
  // Nothing can stand below the open row past the cap, so both its halves mean the row above.
  if (half === "before" || pastCap) at -= 1;
  const quiet = !notable(byId.get(moved) as TreeNode, drafts);
  while (quiet && at >= 0 && (outOfPlace(at) || !displayed(after(at)))) at -= 1;
  return after(at);
}

const WAITING_RANK: Partial<Record<ThreadState, number>> = {
  needs: 0,
  failed: 1,
  unread: 2,
  postponed: 3,
};

/** Whether a thread in this state is listed in «Ждут тебя». */
export const isWaitingState = (state: ThreadState): boolean => WAITING_RANK[state] !== undefined;

/** Rank of the most urgent waiting thread among this one and those nested under it; the lower, the sooner it shows. */
export function urgency(node: TreeNode): number {
  return Math.min(WAITING_RANK[node.state] ?? 9, ...node.children.map(urgency));
}

/** Roots: unordered (new) threads first by recency, then the manual order. */
function buildTree(threads: readonly ThreadLike[], stateOf: (thread: ThreadLike) => ThreadState, order?: readonly string[]): TreeNode[] {
  const rank = rankIn(order);
  const ids = new Set(threads.map((thread) => thread.id));
  const childrenOf = new Map<string, ThreadLike[]>();
  const roots: ThreadLike[] = [];
  for (const thread of threads) {
    const parent = thread.parentThreadId;
    if (parent !== null && parent !== thread.id && ids.has(parent)) {
      const list = childrenOf.get(parent) ?? [];
      list.push(thread);
      childrenOf.set(parent, list);
    } else {
      roots.push(thread);
    }
  }
  const visiting = new Set<string>();
  const build = (thread: ThreadLike): TreeNode => {
    visiting.add(thread.id);
    const children = (childrenOf.get(thread.id) ?? [])
      .filter((child) => !visiting.has(child.id))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(build);
    visiting.delete(thread.id);
    return { thread, state: stateOf(thread), children };
  };
  const byRank = (a: ThreadLike, b: ThreadLike): number => {
    const ra = rank(a.id);
    const rb = rank(b.id);
    if (ra === rb) return b.updatedAt - a.updatedAt;
    if (ra === Number.POSITIVE_INFINITY) return -1;
    if (rb === Number.POSITIVE_INFINITY) return 1;
    return ra - rb;
  };
  return roots.sort(byRank).map(build);
}

/**
 * The threads of a section, in its order, each under its parent among `live`. A parent stands once, where the first of its group would.
 * A thread whose parent is not in `live`, or is its own descendant, is a root.
 */
function buildSectionTree(items: readonly SectionItem[], live: readonly ThreadLike[], stateOf: (id: string) => ThreadState): TreeNode[] {
  const byId = new Map(live.map((thread) => [thread.id, thread]));
  const above = (thread: ThreadLike): ThreadLike | undefined => (thread.parentThreadId === null ? undefined : byId.get(thread.parentThreadId));
  const parentOf = (thread: ThreadLike): ThreadLike | undefined => {
    const seen = new Set<ThreadLike>();
    for (let up = above(thread); up !== undefined && !seen.has(up); up = above(up)) {
      if (up === thread) return undefined;
      seen.add(up);
    }
    return above(thread);
  };
  const roots: TreeNode[] = [];
  const nodes = new Map<string, TreeNode>();
  const place = (thread: ThreadLike): TreeNode => {
    const placed = nodes.get(thread.id);
    if (placed !== undefined) return placed;
    const node: TreeNode = { thread, state: stateOf(thread.id), children: [] };
    nodes.set(thread.id, node);
    const parent = parentOf(thread);
    (parent === undefined ? roots : place(parent).children).push(node);
    return node;
  };
  for (const item of items) place(item.thread);
  return roots;
}

/**
 * Splits threads into the sidebar sections. A thread with a project missing
 * from `projects` is dropped. The filter is a case-insensitive substring over
 * the thread title and the project name.
 */
/** A thread worth seeing in the tree: any state but plain done, or unsent text. */
function notable(node: TreeNode, drafts: ReadonlySet<string>): boolean {
  const { thread, state } = node;
  if (state !== "done" || drafts.has(thread.id) || thread.queuedWork !== "none") return true;
  return node.children.some((child) => notable(child, drafts));
}

/** Every notable root shows; plain done roots fill the list up to `visible`. Tree order is kept. */
function splitVisible(roots: readonly TreeNode[], drafts: ReadonlySet<string>, visible: number): { rows: TreeNode[]; hidden: TreeNode[] } {
  let room = Math.max(0, visible - roots.filter((node) => notable(node, drafts)).length);
  const rows: TreeNode[] = [];
  const hidden: TreeNode[] = [];
  for (const node of roots) {
    if (notable(node, drafts)) rows.push(node);
    else if (room > 0) {
      rows.push(node);
      room -= 1;
    } else hidden.push(node);
  }
  return { rows, hidden };
}

export function inboxSections(
  threads: readonly ThreadLike[],
  projects: readonly ProjectLike[],
  prefs: SidebarPrefs,
  filter = "",
  drafts: ReadonlySet<string> = new Set(),
  now: number = Date.now(),
  /** Plain done threads shown per expanded project before «Ещё N». */
  projectVisible: number = LIMIT_DEFAULTS.projectVisible,
  kept: KeptThread | null = null,
): InboxSections {
  const needle = filter.trim().toLowerCase();
  const projectById = new Map(projects.map((project) => [project.id, project]));
  const pinned = new Set(prefs.pinned);
  const waiting: SectionItem[] = [];
  const working: SectionItem[] = [];
  const servers: SectionItem[] = [];
  const done: SectionItem[] = [];
  const archived: SectionItem[] = [];
  const archivedByProject = new Map<string, ThreadLike[]>();
  const stateById = new Map<string, ThreadState>();
  const live: ThreadLike[] = [];
  const liveByProject = new Map<string, ThreadLike[]>();
  const countByProject = new Map<string, number>();

  for (const thread of threads) {
    const project = projectById.get(thread.projectId);
    if (project === undefined) continue;
    if (
      needle !== "" &&
      !thread.displayTitle.toLowerCase().includes(needle) &&
      !project.name.toLowerCase().includes(needle)
    ) {
      continue;
    }
    if (thread.isArchived) {
      archived.push({ thread, project, state: "done" });
      const own = archivedByProject.get(project.id) ?? [];
      own.push(thread);
      archivedByProject.set(project.id, own);
      continue;
    }
    countByProject.set(project.id, (countByProject.get(project.id) ?? 0) + 1);
    const computed = threadState(thread, prefs.postponed[thread.id], prefs.closed[thread.id], now);
    const state = computed === "done" && kept?.id === thread.id ? kept.state : computed;
    stateById.set(thread.id, state);
    live.push(thread);
    if (state === "working") working.push({ thread, project, state });
    else if (state !== "done") waiting.push({ thread, project, state });
    else if ((thread.servers ?? 0) > 0) servers.push({ thread, project, state });
    else done.push({ thread, project, state });
    const list = liveByProject.get(project.id) ?? [];
    list.push(thread);
    liveByProject.set(project.id, list);
  }

  const recent = (a: SectionItem, b: SectionItem): number => b.thread.updatedAt - a.thread.updatedAt;
  waiting.sort(
    (a, b) =>
      (WAITING_RANK[a.state] ?? 9) - (WAITING_RANK[b.state] ?? 9) || recent(a, b),
  );
  working.sort(recent);
  servers.sort(recent);
  const settled = [...done, ...waiting].sort((a, b) => b.thread.latestAttentionAt - a.thread.latestAttentionAt || recent(a, b));
  archived.sort(recent);
  const placed = new Set([...waiting, ...working, ...servers].map((item) => item.thread.id));
  const draftItems: SectionItem[] = unsentThreads(live, drafts, placed).map((thread) => ({
    thread,
    project: projectById.get(thread.projectId) as ProjectLike,
    state: stateById.get(thread.id) as ThreadState,
  }));

  const latest = new Map<string, number>();
  for (const thread of threads) {
    if (thread.isArchived) continue;
    latest.set(thread.projectId, Math.max(latest.get(thread.projectId) ?? 0, thread.updatedAt));
  }
  const sections: ProjectSection[] = [];
  for (const project of projects) {
    const count = countByProject.get(project.id) ?? 0;
    if (count === 0) continue;
    const roots = buildTree(liveByProject.get(project.id) ?? [], (thread) => stateById.get(thread.id) as ThreadState, prefs.threadOrder[project.id]);
    sections.push({
      project,
      pinned: pinned.has(project.id),
      count,
      ...splitVisible(roots, drafts, projectVisible),
      rootIds: roots.map((node) => node.thread.id),
    });
  }
  const projectRank = rankIn(prefs.projectOrder);
  sections.sort((a, b) => {
    const ra = projectRank(a.project.id);
    const rb = projectRank(b.project.id);
    return (
      Number(b.pinned) - Number(a.pinned) ||
      (ra === rb ? 0 : ra - rb) ||
      (latest.get(b.project.id) ?? 0) - (latest.get(a.project.id) ?? 0) ||
      a.project.name.localeCompare(b.project.name)
    );
  });
  const archivedProjects: ArchivedProject[] = [];
  for (const project of projects) {
    const own = archivedByProject.get(project.id) ?? [];
    if (own.length > 0) archivedProjects.push({ project, count: own.length, rows: buildTree(own, () => "done") });
  }
  const newest = (entry: ArchivedProject): number => Math.max(...entry.rows.map((node) => node.thread.updatedAt));
  archivedProjects.sort((a, b) => newest(b) - newest(a) || a.project.name.localeCompare(b.project.name));
  const hiddenSet = new Set(prefs.hiddenProjects);
  const hiddenProjects = sections.filter((s) => hiddenSet.has(s.project.id)).sort((a, b) => a.project.name.localeCompare(b.project.name));
  const treeOf = (items: readonly SectionItem[]) => buildSectionTree(items, live, (id) => stateById.get(id) as ThreadState);
  return { waiting, waitingTree: treeOf(waiting), working, workingTree: treeOf(working), servers, recent: settled, drafts: draftItems, projects: sections.filter((s) => !hiddenSet.has(s.project.id)), hiddenProjects, archived, archivedProjects };
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Compact age in the dictionary's language: now, 5m, 1h, yesterday, 2d (ru: сейчас, 5м, 1ч, вчера, 2д). */
export function relativeTime(ms: number, now: number, t: Pick<Dict, "timeNow" | "timeYesterday" | "timeMinutes" | "timeHours" | "timeDays">): string {
  const age = Math.max(0, now - ms);
  if (age < MINUTE) return t.timeNow;
  if (age < HOUR) return t.timeMinutes(Math.floor(age / MINUTE));
  if (age < DAY) return t.timeHours(Math.floor(age / HOUR));
  if (age < 2 * DAY) return t.timeYesterday;
  return t.timeDays(Math.floor(age / DAY));
}

/** Project icon set (lucide-react names), all distinct. Small on purpose: the user did not want to drown in icons. */
export const PROJECT_ICONS = [
  "Folder", "Code", "Terminal", "Globe", "Database", "Server", "Cloud", "Cpu", "Bug", "Rocket",
  "Wrench", "Package", "Layers", "Shield", "Key", "Mail", "MessageSquare", "Camera", "Music", "Heart",
  "Star", "BookOpen", "Briefcase", "Building2", "Calendar", "Car", "Coffee", "Compass", "CreditCard", "DollarSign",
  "Film", "Flame", "FlaskConical", "Gamepad2", "Gift", "GraduationCap", "House", "Leaf", "Lightbulb", "Map",
  "Anchor", "Apple", "Archive", "Atom", "Award", "Bike", "Bird", "Bitcoin", "Bot", "Brain",
  "Brush", "Cake", "Cat", "Clapperboard", "Clock", "Crown", "Diamond", "Dog", "Dumbbell", "Feather",
  "Fish", "Flag", "Flower2", "Gem", "Hammer", "Headphones", "Joystick", "Laptop", "Mountain", "Palette",
  "PawPrint", "PenTool", "Plane", "Puzzle", "Ship", "ShoppingCart", "Smartphone", "Sun", "Trophy", "Wallet",
] as const;
export type ProjectIconName = (typeof PROJECT_ICONS)[number];

export const PROJECT_SWATCHES: readonly string[] = [
  "#e5484d", "#f76b15", "#d6a200", "#8db654", "#30a46c", "#12a594",
  "#0091ff", "#3e63dd", "#6e56cf", "#d6409f", "#ab4aba", "#6f6f6f",
];

export interface ProjectChip {
  icon: ProjectIconName;
  color: string;
}

/** One object per look: rows compare chips by identity. */
const chipCache = new Map<string, ProjectChip>();

function chipFor(icon: ProjectIconName, color: string): ProjectChip {
  const key = `${icon} ${color}`;
  const chip = chipCache.get(key) ?? { icon, color };
  chipCache.set(key, chip);
  return chip;
}

function hashString(text: string): number {
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1) {
    hash = (Math.imul(hash, 33) + text.charCodeAt(index)) >>> 0;
  }
  return hash;
}

/**
 * Icon and colour of every project. User overrides win and reserve their icon;
 * the rest get distinct icons by name hash with linear probing, in a stable
 * order (sorted by id), so the result does not depend on list order.
 */
export function projectChips(
  projects: readonly ProjectLike[],
  prefs: SidebarPrefs,
): Map<string, ProjectChip> {
  const sorted = [...projects].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // A stored icon outside the current set (an older, larger set) is ignored.
  const custom = (projectId: string): ProjectIconName | undefined => {
    const icon = prefs.projectStyle[projectId]?.icon;
    return (PROJECT_ICONS as readonly string[]).includes(icon ?? "") ? (icon as ProjectIconName) : undefined;
  };
  const used = new Set<ProjectIconName>();
  for (const project of sorted) {
    const icon = custom(project.id);
    if (icon !== undefined) used.add(icon);
  }
  const chips = new Map<string, ProjectChip>();
  for (const project of sorted) {
    const style = prefs.projectStyle[project.id];
    const hash = hashString(project.name);
    let icon = custom(project.id);
    if (icon === undefined) {
      const size = PROJECT_ICONS.length;
      for (let step = 0; step < size; step += 1) {
        const candidate = PROJECT_ICONS[(hash + step) % size] as ProjectIconName;
        if (!used.has(candidate)) {
          icon = candidate;
          break;
        }
      }
      // More projects than icons: repeats are unavoidable.
      icon ??= PROJECT_ICONS[hash % size] as ProjectIconName;
      used.add(icon);
    }
    chips.set(project.id, chipFor(icon, style?.color ?? (PROJECT_SWATCHES[hash % PROJECT_SWATCHES.length] as string)));
  }
  return chips;
}

/** The attention time the user saw (server clock) is the mark; the client clock never enters it. */
/**
 * «Закрыть» exists for a thread whose turn ended («Завершён» or «Ошибка») or that is postponed; not while it works or asks you.
 * `state` is the shown state; a postpone hides the thread's own one, so that is checked too.
 */
export function canClose(thread: ThreadLike, state: ThreadState): boolean {
  if (state !== "postponed") return state === "unread" || state === "failed";
  const own = threadState(thread, undefined, undefined);
  return own !== "needs" && own !== "working";
}

/** The rename field of the thread header. It belongs to one thread: the header outlives a switch to another. */
export interface RenameDraft {
  threadId: string;
  text: string;
  /** Came back after a failed save; must not take the focus from what the user does now. */
  reopened: boolean;
}

/** The field after a failed rename: open again with the typed text, unless the user already edits a title. */
export function renameAfterFailure(current: RenameDraft | null, threadId: string, text: string): RenameDraft {
  return current ?? { threadId, text, reopened: true };
}

export function postponeThread(prefs: SidebarPrefs, thread: Pick<ThreadLike, "id" | "latestAttentionAt">): SidebarPrefs {
  return { ...prefs, postponed: { ...prefs.postponed, [thread.id]: { at: thread.latestAttentionAt, until: null } } };
}

/**
 * «Закрыть»: drops a postpone. `state` is the thread's own state, without prefs.
 * Only needs/failed get a `closed` mark; an unread thread is closed by reading it.
 */
export function closeThread(prefs: SidebarPrefs, thread: Pick<ThreadLike, "id" | "latestAttentionAt">, state: ThreadState): SidebarPrefs {
  const { [thread.id]: _dropped, ...postponed } = prefs.postponed;
  if (state !== "needs" && state !== "failed") return { ...prefs, postponed };
  return { ...prefs, postponed, closed: { ...prefs.closed, [thread.id]: thread.latestAttentionAt } };
}

/** Undo of «Закрыть»: restores the earlier close mark (none = removes it) and the postpone that closing dropped. */
export function undoCloseThread(prefs: SidebarPrefs, id: string, previous: Postponed | undefined, previousClosed: number | undefined): SidebarPrefs {
  const { [id]: _closed, ...rest } = prefs.closed;
  const closed = previousClosed === undefined ? rest : { ...rest, [id]: previousClosed };
  const reopened = { ...prefs, closed };
  return previous === undefined ? reopened : { ...reopened, postponed: { ...reopened.postponed, [id]: previous } };
}

export function unpostponeThread(prefs: SidebarPrefs, id: string): SidebarPrefs {
  const { [id]: _dropped, ...rest } = prefs.postponed;
  return { ...prefs, postponed: rest };
}

function toggled(list: readonly string[], id: string): string[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}

export function togglePinned(prefs: SidebarPrefs, projectId: string): SidebarPrefs {
  return { ...prefs, pinned: toggled(prefs.pinned, projectId) };
}

export function toggleHidden(prefs: SidebarPrefs, projectId: string): SidebarPrefs {
  return { ...prefs, hiddenProjects: toggled(prefs.hiddenProjects, projectId) };
}

export function toggleExpanded(prefs: SidebarPrefs, projectId: string): SidebarPrefs {
  return { ...prefs, expanded: toggled(prefs.expanded, projectId) };
}

export function toggleSection(prefs: SidebarPrefs, id: SectionId): SidebarPrefs {
  return { ...prefs, hiddenSections: toggled(prefs.hiddenSections, id) };
}

/** Sets the icon of a provider; undefined = back to automatic. */
export function setProviderIcon(prefs: SidebarPrefs, providerId: string, icon: string | undefined): SidebarPrefs {
  return { ...prefs, providerIcons: withKey(prefs.providerIcons, providerId, icon) };
}

/** Sets or, with an empty style, clears a project's icon and colour. */
export function setProjectStyle(
  prefs: SidebarPrefs,
  projectId: string,
  style: ProjectStyle,
): SidebarPrefs {
  const { [projectId]: _old, ...rest } = prefs.projectStyle;
  const clean: ProjectStyle = {};
  if (style.icon !== undefined) clean.icon = style.icon;
  if (style.color !== undefined) clean.color = style.color;
  return {
    ...prefs,
    projectStyle: Object.keys(clean).length === 0 ? rest : { ...rest, [projectId]: clean },
  };
}

// ---- Prefs operations: the client sends what changed, the server applies it to the stored copy. ----

/** Fields stored as dictionaries; an op sets or (no `value`) deletes one key. */
export type DictField = "postponed" | "closed" | "projectStyle" | "threadOrder" | "providerIcons";
/** Fields stored as string lists; an op replaces the whole list (two devices editing one list lose one edit: accepted). */
export type ListField = "pinned" | "hiddenProjects" | "expanded" | "projectOrder" | "sectionOrder" | "hiddenSections";

export type PrefsOp =
  | { field: "postponed"; key: string; value?: Postponed }
  | { field: "closed"; key: string; value?: number }
  | { field: "projectStyle"; key: string; value?: ProjectStyle }
  | { field: "threadOrder"; key: string; value?: string[] }
  | { field: "providerIcons"; key: string; value?: string }
  | { field: ListField; value: string[] };

const DICT_FIELDS: readonly DictField[] = ["postponed", "closed", "projectStyle", "threadOrder", "providerIcons"];
const LIST_FIELDS: readonly ListField[] = ["pinned", "hiddenProjects", "expanded", "projectOrder", "sectionOrder", "hiddenSections"];

function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => Object.hasOwn(b, key) && sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

/** What changed from `before` to `after`: dictionaries by key, lists as a whole. */
export function diffPrefs(before: SidebarPrefs, after: SidebarPrefs): PrefsOp[] {
  const ops: PrefsOp[] = [];
  for (const field of DICT_FIELDS) {
    const was = before[field] as Record<string, unknown>;
    const now = after[field] as Record<string, unknown>;
    for (const key of Object.keys(now)) {
      if (!sameValue(own(was, key), now[key])) ops.push({ field, key, value: now[key] } as PrefsOp);
    }
    for (const key of Object.keys(was)) {
      if (!Object.hasOwn(now, key)) ops.push({ field, key } as PrefsOp);
    }
  }
  for (const field of LIST_FIELDS) {
    if (!sameValue(before[field], after[field])) ops.push({ field, value: [...after[field]] });
  }
  return ops;
}

/** Pure: returns a new prefs object. The same function runs on the client (optimistic) and on the server. */
export function applyOps(prefs: SidebarPrefs, ops: readonly PrefsOp[]): SidebarPrefs {
  return ops.reduce(applyOp, prefs);
}

function withKey<T>(record: Record<string, T>, key: string, value: T | undefined): Record<string, T> {
  const { [key]: _old, ...rest } = record;
  return value === undefined ? rest : { ...rest, [key]: value };
}

function applyOp(prefs: SidebarPrefs, op: PrefsOp): SidebarPrefs {
  switch (op.field) {
    case "postponed":
      return { ...prefs, postponed: withKey(prefs.postponed, op.key, op.value) };
    case "closed":
      return { ...prefs, closed: withKey(prefs.closed, op.key, op.value) };
    case "projectStyle":
      return { ...prefs, projectStyle: withKey(prefs.projectStyle, op.key, op.value) };
    case "threadOrder":
      return { ...prefs, threadOrder: withKey(prefs.threadOrder, op.key, op.value) };
    case "providerIcons":
      return { ...prefs, providerIcons: withKey(prefs.providerIcons, op.key, op.value) };
    default:
      return { ...prefs, [op.field]: [...op.value] };
  }
}

/** What the server knows about a thread when it cleans marks. */
export interface ThreadMarkInfo {
  archivedAt: number | null;
  latestAttentionAt: number;
}

/**
 * Ops that drop marks which no longer act. `checked` are the thread ids the server asked about;
 * a checked id missing from `found` stays: absence does not prove a delete (`thread.deleted` handles that). Marks of unchecked ids stay.
 */
export function cleanupOps(prefs: SidebarPrefs, checked: readonly string[], found: ReadonlyMap<string, ThreadMarkInfo>, now: number): PrefsOp[] {
  const ops: PrefsOp[] = [];
  for (const id of checked) {
    const info = found.get(id);
    const postponed = own(prefs.postponed, id);
    const closed = own(prefs.closed, id);
    if (info === undefined) continue;
    if (info.archivedAt !== null) {
      if (postponed !== undefined) ops.push({ field: "postponed", key: id });
      if (closed !== undefined) ops.push({ field: "closed", key: id });
      continue;
    }
    // A postpone outlives new attention (see `threadState`); `thread.active` drops it when the user resumes the thread.
    if (postponed !== undefined && postponed.until !== null && now >= postponed.until) {
      ops.push({ field: "postponed", key: id });
    }
    if (closed !== undefined && info.latestAttentionAt > closed) ops.push({ field: "closed", key: id });
  }
  return ops;
}

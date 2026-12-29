// Second laptop ("peer"): its own bb server with its own threads. This file is pure mapping, shared by the server, the app and tests.
// Thread and project ids are unique across servers, except the implicit personal project, which has the same id on every server.
import type { Host } from "./hosts.ts";
import { DEFAULT_PREFS, applyOps } from "./model.ts";
import type { PrefsOp, ProjectLike, SidebarPrefs, ThreadLike } from "./model.ts";

export const PERSONAL = "proj_personal";
export const PEER_PERSONAL = "proj_personal@peer";

export const fromPeerProject = (id: string): string => (id === PERSONAL ? PEER_PERSONAL : id);
export const toPeerProject = (id: string): string => (id === PEER_PERSONAL ? PERSONAL : id);

export interface PeerThread {
  id: string;
  projectId: string;
  parentThreadId: string | null;
  title: string;
  status: string;
  queuedWork: string;
  hasPendingInteraction: boolean;
  isUnread: boolean;
  background: number;
  /** The machine it runs on, by the peer's ids; null = the peer itself. */
  hostId: string | null;
  createdAt: number;
  updatedAt: number;
  latestAttentionAt: number;
}

export interface PeerSnapshot {
  url: string;
  /** The peer's own machine, by the peer's id. */
  hostId: string;
  name: string;
  /** This laptop's id on the peer's server. */
  selfId: string | null;
  /** The peer's id in this server's machine list, when it is enrolled here too: both become one tab. */
  aliasId: string | null;
  online: boolean;
  lastOkAt: number | null;
  threads: PeerThread[];
  projects: ProjectLike[];
  prefs: SidebarPrefs;
}

type Raw = Record<string, unknown>;
const str = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** One row of `bb thread list --json`; null for a row the sidebar does not show. */
export function parsePeerThread(raw: Raw): PeerThread | null {
  const id = str(raw.id);
  const projectId = str(raw.projectId);
  if (id === null || projectId === null || raw.visibility === "hidden" || raw.archivedAt != null || raw.deletedAt != null) return null;
  const activity = (raw.activity ?? {}) as Raw;
  const latestAttentionAt = num(raw.latestAttentionAt);
  return {
    id,
    projectId: fromPeerProject(projectId),
    parentThreadId: str(raw.parentThreadId),
    title: (str(raw.title) ?? str(raw.titleFallback) ?? id).slice(0, 200),
    status: str(raw.status) ?? "idle",
    queuedWork: str(raw.queuedWork) ?? "none",
    hasPendingInteraction: raw.hasPendingInteraction === true,
    isUnread: latestAttentionAt > num(raw.lastReadAt),
    background: num(activity.activeBackgroundCommandCount) + num(activity.activeBackgroundAgentCount) + num(activity.activeWorkflowCount),
    hostId: str(raw.environmentHostId),
    createdAt: num(raw.createdAt),
    updatedAt: num(raw.updatedAt),
    latestAttentionAt,
  };
}

function mapProjects(prefs: SidebarPrefs, map: (id: string) => string): SidebarPrefs {
  const keys = <T>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).map(([key, value]) => [map(key), value]));
  return {
    ...prefs,
    pinned: prefs.pinned.map(map),
    hiddenProjects: prefs.hiddenProjects.map(map),
    expanded: prefs.expanded.map(map),
    projectOrder: prefs.projectOrder.map(map),
    projectStyle: keys(prefs.projectStyle),
    threadOrder: keys(prefs.threadOrder),
  };
}
export const prefsFromPeer = (prefs: SidebarPrefs): SidebarPrefs => mapProjects(prefs, fromPeerProject);

/** Ops as the peer stores them: with its own personal project id. */
export function opsToPeer(ops: readonly PrefsOp[]): PrefsOp[] {
  return ops.map((op): PrefsOp => {
    if (op.field === "projectStyle" || op.field === "threadOrder") return { ...op, key: toPeerProject(op.key) } as PrefsOp;
    if ("key" in op) return op;
    return { ...op, value: op.value.map(toPeerProject) };
  });
}

/** Both laptops' marks as one: ids never clash, so dictionaries join and lists follow each other. */
export function mergePrefs(local: SidebarPrefs, peer: SidebarPrefs): SidebarPrefs {
  const list = (a: readonly string[], b: readonly string[]) => [...new Set([...a, ...b])];
  return {
    postponed: { ...peer.postponed, ...local.postponed },
    closed: { ...peer.closed, ...local.closed },
    projectStyle: { ...peer.projectStyle, ...local.projectStyle },
    threadOrder: { ...peer.threadOrder, ...local.threadOrder },
    pinned: list(local.pinned, peer.pinned),
    hiddenProjects: list(local.hiddenProjects, peer.hiddenProjects),
    expanded: list(local.expanded, peer.expanded),
    projectOrder: list(local.projectOrder, peer.projectOrder),
    // How this list looks, not marks of a thread or project: each laptop keeps its own.
    sectionOrder: local.sectionOrder,
    hiddenSections: local.hiddenSections,
    providerIcons: local.providerIcons,
  };
}

/** Every thread and project id the peer owns. */
export function peerIds(peer: Pick<PeerSnapshot, "threads" | "projects" | "prefs">): ReadonlySet<string> {
  const { prefs } = peer;
  return new Set([
    ...peer.threads.map((thread) => thread.id),
    ...peer.projects.map((project) => project.id),
    ...Object.keys(prefs.postponed),
    ...Object.keys(prefs.closed),
    ...Object.keys(prefs.projectStyle),
    ...Object.keys(prefs.threadOrder),
    ...prefs.pinned,
    ...prefs.hiddenProjects,
    ...prefs.expanded,
    ...prefs.projectOrder,
  ]);
}

/** Sends every change to the laptop that owns the thread or project; a list op becomes one op per laptop whose part changed. */
export function splitOps(
  ops: readonly PrefsOp[], owned: ReadonlySet<string>, local: SidebarPrefs, peer: SidebarPrefs,
): { local: PrefsOp[]; peer: PrefsOp[] } {
  const out = { local: [] as PrefsOp[], peer: [] as PrefsOp[] };
  for (const op of ops) {
    if (op.field === "providerIcons" || op.field === "sectionOrder" || op.field === "hiddenSections") {
      out.local.push(op);
      continue;
    }
    if ("key" in op) {
      (owned.has(op.key) ? out.peer : out.local).push(op);
      continue;
    }
    const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, index) => id === b[index]);
    const mine = op.value.filter((id) => !owned.has(id));
    const theirs = op.value.filter((id) => owned.has(id));
    if (!same(mine, local[op.field])) out.local.push({ field: op.field, value: mine });
    if (!same(theirs, peer[op.field])) out.peer.push({ field: op.field, value: theirs });
  }
  return out;
}

export function patchPeer(peer: PeerSnapshot, ops: readonly PrefsOp[]): PeerSnapshot {
  return { ...peer, prefs: applyOps(peer.prefs ?? DEFAULT_PREFS, ops) };
}

/**
 * The entry of this window's server list that is the peer. Its own laptop lists it as the built-in server, without the address,
 * so with no such address the built-in one is meant, unless it is the server shown now.
 */
export function peerServer<T extends { origin: string; kind: string; active: boolean }>(servers: readonly T[], url: string): T | undefined {
  return servers.find((server) => server.kind === "local" && !server.active) ?? servers.find((server) => server.origin === url);
}

/** One tab per laptop: the peer's tab replaces its entry in this server's machine list. */
export function mergeHosts(hosts: readonly Host[], peer: PeerSnapshot | null): Host[] {
  if (peer === null) return [...hosts];
  return [
    ...hosts.filter((host) => host.id !== peer.aliasId && host.id !== peer.hostId),
    { id: peer.hostId, name: peer.name, status: peer.online ? "connected" : "disconnected", lastSeenAt: peer.lastOkAt },
  ];
}

export type PeerThreadLike = ThreadLike & { peer: true };

/**
 * The last result by thread id: a new object for an unchanged thread would render its row again. Compared by content, because
 * the RPC cache keeps equal objects only at the same list position, and a thread moves when it works.
 */
let lastRows: ReadonlyMap<string, PeerThreadLike> = new Map();

/** The peer's threads as sidebar rows, each under the laptop that runs it. */
export function peerRows(peer: PeerSnapshot, primary: Host | undefined): PeerThreadLike[] {
  const rows = peer.threads.map((thread): PeerThreadLike => {
    const row = peerRow(peer, primary, thread);
    const last = lastRows.get(thread.id);
    return last !== undefined && JSON.stringify(last) === JSON.stringify(row) ? last : row;
  });
  lastRows = new Map(rows.map((row) => [row.id, row]));
  return rows;
}

function peerRow(peer: PeerSnapshot, primary: Host | undefined, thread: PeerThread): PeerThreadLike {
  return {
    id: thread.id,
    projectId: thread.projectId,
    parentThreadId: thread.parentThreadId,
    displayTitle: thread.title,
    latestAttentionAt: thread.latestAttentionAt,
    queuedWork: thread.queuedWork,
    href: `${peer.url}/projects/${toPeerProject(thread.projectId)}/threads/${thread.id}`,
    status: thread.status,
    hasPendingInteraction: thread.hasPendingInteraction,
    indicator: thread.hasPendingInteraction ? "waiting-for-input" : "none",
    activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: thread.background },
    isUnread: thread.isUnread,
    isArchived: false,
    host: thread.hostId !== null && thread.hostId === peer.selfId && primary !== undefined ? { id: primary.id, name: primary.name } : { id: peer.hostId, name: peer.name },
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    peer: true,
  };
}

/** The last result per source thread: a new object for an unchanged thread would render its row again. */
const aliased = new WeakMap<object, Pick<ThreadLike, "host">>();

/** This server's threads on the peer's machine join the peer's tab. */
export function aliasHost<T extends Pick<ThreadLike, "host">>(threads: readonly T[], peer: PeerSnapshot | null): readonly T[] {
  if (peer === null || peer.aliasId === null) return threads;
  return threads.map((thread) => {
    if (thread.host?.id !== peer.aliasId) return thread;
    const last = aliased.get(thread);
    if (last?.host?.id === peer.hostId && last.host.name === peer.name) return last as T;
    const next = { ...thread, host: { id: peer.hostId, name: peer.name } };
    aliased.set(thread, next);
    return next;
  });
}

/** Both laptops' projects; a name that exists on both gets the peer's name after it. */
export function mergeProjects<T extends ProjectLike>(projects: readonly T[], peer: PeerSnapshot | null): ProjectLike[] {
  if (peer === null) return [...projects];
  const names = new Set(projects.map((project) => project.name));
  const personal = projects.find((project) => project.id === PERSONAL)?.name;
  return [
    ...projects,
    ...peer.projects.map((project) => {
      const name = project.id === PEER_PERSONAL ? (personal ?? project.name) : project.name;
      return { id: project.id, name: names.has(name) ? `${name} · ${peer.name}` : name };
    }),
  ];
}

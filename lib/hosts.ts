import { threadState } from "./model.ts";
import type { SidebarPrefs, ThreadLike } from "./model.ts";

export interface Host {
  id: string;
  name: string;
  status: "connected" | "disconnected";
  lastSeenAt: number | null;
}

export interface HostCounts {
  attention: number;
  working: number;
}

export function orderHosts(hosts: readonly Host[], primaryHostId: string | null): Host[] {
  return [...hosts].sort((a, b) =>
    Number(b.id === primaryHostId) - Number(a.id === primaryHostId) || a.name.localeCompare(b.name),
  );
}

/** Whether both lists show the same. `lastSeenAt` is shown only for a disconnected machine; for a connected one it moves all the time. */
export function sameHosts(a: readonly Host[], b: readonly Host[]): boolean {
  const shown = (hosts: readonly Host[]) =>
    JSON.stringify(hosts.map(({ id, name, status, lastSeenAt }) => [id, name, status, status === "disconnected" ? lastSeenAt : null]));
  return shown(a) === shown(b);
}

/** Narrow places show «Alex» for «MacBook Air — Alex», when every machine is named that way and the endings differ. */
export function shortHostName(name: string, hosts: Iterable<Pick<Host, "name">>): string {
  const ending = (full: string) => full.split(/\s—\s/).slice(1).join(" — ").trim();
  const endings = [...hosts].map((host) => ending(host.name));
  return endings.includes("") || new Set(endings).size < endings.length ? name : ending(name) || name;
}

export function resolveHostScope(hosts: ReadonlyMap<string, Host>, selectedId: string | null): string | null {
  return hosts.size >= 2 && selectedId !== null && hosts.has(selectedId) ? selectedId : null;
}

export function threadHostId(thread: Pick<ThreadLike, "host">, primaryHostId: string | null): string | null {
  return thread.host?.id ?? primaryHostId;
}

export function scopeThreads<T extends Pick<ThreadLike, "host">>(
  threads: readonly T[], scope: string | null, primaryHostId: string | null,
): readonly T[] {
  return scope === null ? threads : threads.filter((thread) => threadHostId(thread, primaryHostId) === scope);
}

export function threadHostChip(
  host: Host | undefined, hostCount: number, scope: string | null, primaryHostId: string | null,
): Host | undefined {
  return hostCount >= 2 && scope === null && host?.id !== primaryHostId ? host : undefined;
}

export function offlineHostBanner(hosts: ReadonlyMap<string, Host>, scope: string | null): Host | undefined {
  if (hosts.size < 2 || scope === null) return undefined;
  const host = hosts.get(scope);
  return host?.status === "disconnected" ? host : undefined;
}

/** Counts live thread states across all hosts, regardless of the selected scope. */
export function countHostThreads(
  threads: readonly ThreadLike[], primaryHostId: string | null,
  prefs: Pick<SidebarPrefs, "postponed" | "closed">, now: number,
): { totalAttention: number; byHost: ReadonlyMap<string | null, HostCounts> } {
  const byHost = new Map<string | null, HostCounts>();
  let totalAttention = 0;
  for (const thread of threads) {
    if (thread.isArchived) continue;
    const state = threadState(thread, prefs.postponed[thread.id], prefs.closed[thread.id], now);
    if (state !== "needs" && state !== "failed" && state !== "working") continue;
    const id = threadHostId(thread, primaryHostId);
    const counts = byHost.get(id) ?? { attention: 0, working: 0 };
    if (state === "working") counts.working += 1;
    else {
      counts.attention += 1;
      totalAttention += 1;
    }
    byHost.set(id, counts);
  }
  return { totalAttention, byHost };
}

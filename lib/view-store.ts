// Session view state shared by the thread list and the footer button; outside the rows, so a remounted row keeps it.
import { useSyncExternalStore } from "react";

let archiveView = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit(): void {
  for (const listener of listeners) listener();
}

export function setArchiveView(next: boolean): void {
  archiveView = next;
  emit();
}

export function toggleArchiveView(): void {
  setArchiveView(!archiveView);
}

export function useArchiveView(): boolean {
  return useSyncExternalStore(subscribe, () => archiveView);
}

let hostScope: string | null = null;

export function setHostScope(next: string | null): void {
  if (next === hostScope) return;
  hostScope = next;
  emit();
}

export function useHostScope(): string | null {
  return useSyncExternalStore(subscribe, () => hostScope);
}

function toggled(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

// Threads whose child threads are shown. A new Set on every change, so the snapshot identity tells React.
let childrenOpen: ReadonlySet<string> = new Set();

export function toggleChildren(threadId: string): void {
  childrenOpen = toggled(childrenOpen, threadId);
  emit();
}

/** The sections that group threads under their parents; a parent can head a group in both and folds in each apart. */
export type GroupedSection = "waiting" | "working";

// These sections show their groups open, so there the folded parents are remembered.
let groupsFolded: Readonly<Record<GroupedSection, ReadonlySet<string>>> = { waiting: new Set(), working: new Set() };

export function toggleGroup(section: GroupedSection, threadId: string): void {
  groupsFolded = { ...groupsFolded, [section]: toggled(groupsFolded[section], threadId) };
  emit();
}

export function useFoldedGroups(section: GroupedSection): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => groupsFolded[section]);
}

/** The open thread whose parents were unfolded; `done` is false until the list knows the thread. Outlives the list, like the set. */
let revealed: { id: string; done: boolean } | null = null;

/** Unfolds the parents of the open thread once per opening: the user may fold them again. No thread open changes nothing. */
export function revealThread(threadId: string | null, byId: ReadonlyMap<string, { parentThreadId: string | null }>): void {
  if (threadId === null) return;
  if (revealed?.id !== threadId) revealed = { id: threadId, done: false };
  if (revealed.done || !byId.has(threadId)) return;
  revealed.done = true;
  const parents = new Set<string>();
  let parent = byId.get(threadId)?.parentThreadId ?? null;
  // The set also stops a cycle of parents.
  while (parent !== null && parent !== threadId && !parents.has(parent)) {
    parents.add(parent);
    parent = byId.get(parent)?.parentThreadId ?? null;
  }
  if (parents.size === 0) return;
  childrenOpen = new Set([...childrenOpen, ...parents]);
  const unfolded = (section: GroupedSection) => new Set([...groupsFolded[section]].filter((id) => !parents.has(id)));
  groupsFolded = { waiting: unfolded("waiting"), working: unfolded("working") };
  emit();
}

export function useChildrenOpen(threadId: string): boolean {
  return useSyncExternalStore(subscribe, () => childrenOpen.has(threadId));
}

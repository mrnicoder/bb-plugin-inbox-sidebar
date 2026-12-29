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

// Threads whose child threads are shown. A new Set on every change, so the snapshot identity tells React.
let childrenOpen: ReadonlySet<string> = new Set();

export function toggleChildren(threadId: string): void {
  const next = new Set(childrenOpen);
  if (next.has(threadId)) next.delete(threadId);
  else next.add(threadId);
  childrenOpen = next;
  emit();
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
  emit();
}

export function useChildrenOpen(threadId: string): boolean {
  return useSyncExternalStore(subscribe, () => childrenOpen.has(threadId));
}

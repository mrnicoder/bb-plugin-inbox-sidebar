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

export function useChildrenOpen(threadId: string): boolean {
  return useSyncExternalStore(subscribe, () => childrenOpen.has(threadId));
}

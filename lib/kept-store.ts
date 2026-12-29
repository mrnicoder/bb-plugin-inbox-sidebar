// Keeps the open thread in «Ждут тебя» after bb marks it read, until the user opens another one.
// Outside React: a phone unmounts the sidebar while a thread is open. The rule is pure; the store only holds its memory.
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { threadState } from "./model.ts";
import type { KeptThread, SidebarPrefs, ThreadLike, ThreadState } from "./model.ts";

/** Computed states of the live threads, by id. */
export type States = ReadonlyMap<string, ThreadState>;

export interface KeptMemory {
  /** The last opened thread: a screen without a thread does not replace it. */
  openId: string | null;
  /** The last seen waiting state of the threads that wait now, and of the open one after it was read or postponed. */
  waiting: ReadonlyMap<string, KeptThread["state"]>;
  /** Threads the user closed. Work or a question ends the mark; an unread or failed state only when the value, seen done since, is true. */
  closed: ReadonlyMap<string, boolean>;
}

export const NOTHING_KEPT: KeptMemory = { openId: null, waiting: new Map(), closed: new Map() };

/** All threads count, whatever the filter and the machine tab show: hiding a row must not forget it. */
export function liveStates(threads: readonly ThreadLike[], prefs: Pick<SidebarPrefs, "postponed" | "closed">, now: number): States {
  return new Map(
    threads.filter((thread) => !thread.isArchived).map((thread) => [thread.id, threadState(thread, prefs.postponed[thread.id], prefs.closed[thread.id], now)]),
  );
}

/** The state a thread waited with before it was read; undefined when it did not wait or the user closed it. */
function rememberedState(memory: KeptMemory, id: string): KeptThread["state"] | undefined {
  return memory.closed.has(id) ? undefined : memory.waiting.get(id);
}

/** The open thread, when only reading it made it done. */
export function keptThread(memory: KeptMemory, states: States, activeThreadId: string | null): KeptThread | null {
  const id = activeThreadId ?? memory.openId;
  if (id === null || states.get(id) !== "done") return null;
  const state = rememberedState(memory, id);
  return state === undefined ? null : { id, state };
}

/**
 * The memory after these states were shown, or after another thread opened over them: one rule for both.
 * For the same `activeThreadId`, `keptThread` answers the same before and after, so a commit needs no render of its caller.
 */
export function advanceMemory(memory: KeptMemory, states: States, activeThreadId: string | null): KeptMemory {
  const openId = activeThreadId ?? memory.openId;
  const waiting = new Map<string, KeptThread["state"]>();
  for (const [id, state] of states) if (state === "unread" || state === "failed") waiting.set(id, state);
  const before = openId === null ? undefined : memory.waiting.get(openId);
  const openState = openId === null ? undefined : states.get(openId);
  // Missing (archived) and postponed can be undone, so the thread must still have its state then.
  const readOrAway = openState === undefined || openState === "done" || openState === "postponed";
  if (openId !== null && before !== undefined && readOrAway) waiting.set(openId, before);
  const closed = new Map<string, boolean>();
  for (const [id, seenDone] of memory.closed) {
    if (openId !== memory.openId && id !== openId) continue;
    const state = states.get(id);
    const waitsAgain = state === "working" || state === "needs" || (seenDone && (state === "unread" || state === "failed"));
    if (!waitsAgain) closed.set(id, seenDone || state === "done");
  }
  return { openId, waiting, closed };
}

export interface KeptStore {
  kept: (states: States, activeThreadId: string | null) => KeptThread | null;
  /** Silent, see `advanceMemory`, unless it opens another thread: a caller that does not know the open one shows the old kept one. */
  commit: (states: States, activeThreadId: string | null) => void;
  /** Another thread is on the screen, reported without its state: the header is there when the list is not. */
  open: (id: string) => void;
  remembered: (id: string) => KeptThread["state"] | undefined;
  /** «Закрыть»: the thread is not kept, even when its read arrives later. */
  close: (id: string) => void;
  /** Undo of `close`. */
  reopen: (id: string) => void;
  subscribe: (listener: () => void) => () => void;
  /** Moves on `open`, `close`, `reopen` and a commit that opens another thread. */
  version: () => number;
}

export function createKeptStore(): KeptStore {
  let memory = NOTHING_KEPT;
  let lastStates: States = new Map();
  let version = 0;
  const listeners = new Set<() => void>();
  const announce = (next: KeptMemory) => {
    memory = next;
    version += 1;
    for (const listener of listeners) listener();
  };
  const setClosed = (closed: ReadonlyMap<string, boolean>) => announce({ ...memory, closed });
  return {
    kept: (states, activeThreadId) => keptThread(memory, states, activeThreadId),
    commit(states, activeThreadId) {
      lastStates = states;
      const next = advanceMemory(memory, states, activeThreadId);
      if (next.openId === memory.openId) memory = next;
      else announce(next);
    },
    open: (id) => announce(advanceMemory(memory, lastStates, id)),
    remembered: (id) => rememberedState(memory, id),
    close: (id) => setClosed(new Map(memory.closed).set(id, false)),
    reopen(id) {
      if (memory.closed.has(id)) setClosed(new Map([...memory.closed].filter(([other]) => other !== id)));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    version: () => version,
  };
}

/** The plugin-wide store. */
export const keptStore: KeptStore = createKeptStore();

/** Renders again after «Закрыть», its undo and `open`: none of them changes the threads. */
export function useKeptVersion(): number {
  return useSyncExternalStore(keptStore.subscribe, keptStore.version);
}

/**
 * `states` is null while threads or prefs are loading. Not `ready` (the threads failed to refresh), they still show
 * what is kept but are not committed: a stale or empty list must not wipe the memory.
 */
export function useKeptThread(states: States | null, activeThreadId: string | null, ready = true): KeptThread | null {
  const version = useKeptVersion();
  useEffect(() => {
    if (states !== null && ready) keptStore.commit(states, activeThreadId);
  }, [states, activeThreadId, version, ready]);
  return useMemo(() => (states === null ? null : keptStore.kept(states, activeThreadId)), [states, activeThreadId, version]);
}

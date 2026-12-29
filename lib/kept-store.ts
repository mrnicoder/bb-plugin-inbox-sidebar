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
  /** The last seen waiting state of the threads that wait now, and of the open one after it was read. */
  waiting: ReadonlyMap<string, KeptThread["state"]>;
  /** Threads the user closed. The value: seen done since, so a new waiting state is a new event and ends the mark. */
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

/** The memory after these states were shown. `keptThread` answers the same before and after, so a commit needs no render. */
export function advanceMemory(memory: KeptMemory, states: States, activeThreadId: string | null): KeptMemory {
  const openId = activeThreadId ?? memory.openId;
  const waiting = new Map<string, KeptThread["state"]>();
  for (const [id, state] of states) if (state === "unread" || state === "failed") waiting.set(id, state);
  const before = openId === null ? undefined : memory.waiting.get(openId);
  // Missing counts as done here: an archived thread can come back through undo.
  if (openId !== null && before !== undefined && (states.get(openId) ?? "done") === "done") waiting.set(openId, before);
  const closed = new Map<string, boolean>();
  for (const [id, seenDone] of memory.closed) {
    if (openId !== memory.openId && id !== openId) continue;
    const state = states.get(id);
    const waitsAgain = seenDone && (state === "unread" || state === "failed" || state === "needs");
    if (!waitsAgain) closed.set(id, seenDone || state === "done");
  }
  return { openId, waiting, closed };
}

export interface KeptStore {
  kept: (states: States, activeThreadId: string | null) => KeptThread | null;
  /** Silent: see `advanceMemory`. */
  commit: (states: States, activeThreadId: string | null) => void;
  remembered: (id: string) => KeptThread["state"] | undefined;
  /** «Закрыть»: the thread is not kept, even when its read arrives later. */
  close: (id: string) => void;
  /** Undo of `close`. */
  reopen: (id: string) => void;
  subscribe: (listener: () => void) => () => void;
  /** Moves only on `close` and `reopen`. */
  version: () => number;
}

export function createKeptStore(): KeptStore {
  let memory = NOTHING_KEPT;
  let version = 0;
  const listeners = new Set<() => void>();
  const setClosed = (closed: ReadonlyMap<string, boolean>) => {
    memory = { ...memory, closed };
    version += 1;
    for (const listener of listeners) listener();
  };
  return {
    kept: (states, activeThreadId) => keptThread(memory, states, activeThreadId),
    commit(states, activeThreadId) {
      memory = advanceMemory(memory, states, activeThreadId);
    },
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

/** Renders again after «Закрыть» and its undo: neither changes a thread that is already read. */
export function useKeptVersion(): number {
  return useSyncExternalStore(keptStore.subscribe, keptStore.version);
}

/** `states` is null while threads or prefs are loading: an empty list must not wipe the memory. */
export function useKeptThread(states: States | null, activeThreadId: string | null): KeptThread | null {
  const version = useKeptVersion();
  useEffect(() => {
    if (states !== null) keptStore.commit(states, activeThreadId);
  }, [states, activeThreadId, version]);
  return useMemo(() => (states === null ? null : keptStore.kept(states, activeThreadId)), [states, activeThreadId, version]);
}

// One undo offer for the whole plugin: the row buttons, the thread menu, the commands and the phone all feed it.
// Pure (no React): the store takes its clock and timers, so tests drive it without waiting.

/** How long the offer stays; hovering or focusing the bar stops the clock. */
export const UNDO_MS = 8000;

export interface UndoEntry {
  label: string;
  run: () => void;
}

export interface Scheduler {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
  now: () => number;
}

const realScheduler: Scheduler = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
};

export type HoldSource = "hover" | "focus";

export interface UndoStore {
  offer: (entry: UndoEntry) => void;
  /** Runs the offered undo once and clears the offer. */
  undo: () => void;
  dismiss: () => void;
  /** The timer stops while any source holds it and resumes with the time that was left. */
  hold: (source: HoldSource, held: boolean) => void;
  subscribe: (listener: () => void) => () => void;
  current: () => UndoEntry | null;
}

export function createUndoStore(scheduler: Scheduler = realScheduler, duration: number = UNDO_MS): UndoStore {
  let entry: UndoEntry | null = null;
  let timer: unknown = null;
  let remaining = duration;
  let startedAt = 0;
  const holds = new Set<HoldSource>();
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) listener();
  };
  const stopTimer = () => {
    if (timer !== null) scheduler.clearTimeout(timer);
    timer = null;
  };
  const startTimer = () => {
    stopTimer();
    startedAt = scheduler.now();
    timer = scheduler.setTimeout(() => {
      timer = null;
      entry = null;
      emit();
    }, remaining);
  };
  const clear = () => {
    stopTimer();
    entry = null;
    emit();
  };

  return {
    offer(next) {
      entry = next;
      remaining = duration;
      if (holds.size === 0) startTimer();
      else stopTimer();
      emit();
    },
    undo() {
      const taken = entry;
      if (taken === null) return;
      clear();
      taken.run();
    },
    dismiss() {
      if (entry !== null) clear();
    },
    hold(source, held) {
      const was = holds.size > 0;
      if (held) holds.add(source);
      else holds.delete(source);
      const now = holds.size > 0;
      if (entry === null || was === now) return;
      if (now) {
        remaining = Math.max(0, remaining - (scheduler.now() - startedAt));
        stopTimer();
      } else {
        startTimer();
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    current: () => entry,
  };
}

/** The plugin-wide store. */
export const undoStore: UndoStore = createUndoStore();

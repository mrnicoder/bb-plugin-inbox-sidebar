import { useSyncExternalStore } from "react";
import { undoStore } from "../lib/undo-store.ts";
import type { UndoEntry } from "../lib/undo-store.ts";

/** The one offered undo, or null. */
export function useUndoEntry(): UndoEntry | null {
  return useSyncExternalStore(undoStore.subscribe, undoStore.current);
}

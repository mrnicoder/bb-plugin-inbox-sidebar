// Which project's «Иконка и цвет» window is open; any surface can ask, the app overlay renders it.
import { useSyncExternalStore } from "react";

let projectId: string | null = null;
const listeners = new Set<() => void>();

export function requestStyle(next: string | null): void {
  projectId = next;
  for (const listener of listeners) listener();
}

export function useStyleRequest(): string | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => projectId,
  );
}

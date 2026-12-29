// «Позже», «Закрыть», «В архив»: one implementation behind the row buttons, the thread menu and the commands.
// Every close and archive offers the same undo.
import { toast } from "sonner";
import type { Dict } from "../lib/i18n.ts";
import { canClose, closeThread, postponeThread, threadState, undoCloseThread, unpostponeThread } from "../lib/model.ts";
import type { Postponed, SidebarPrefs, ThreadLike } from "../lib/model.ts";
import { keptStore } from "../lib/kept-store.ts";
import { undoStore } from "../lib/undo-store.ts";
import type { PrefsState } from "./usePrefs.ts";

export interface ThreadOps {
  postpone: (id: string) => void;
  unpostpone: (id: string) => void;
  close: (id: string) => void;
  archive: (id: string) => void;
  unarchive: (id: string) => void;
  /** Whether «Закрыть» is available for the thread now; `close` does nothing otherwise. */
  canClose: (id: string) => boolean;
}

/** Shows a failed action as a toast, for places without an error line of their own. */
export function reportFailure(t: Dict, work: Promise<unknown>): void {
  work.catch((cause: unknown) => toast.error(t.actionFailed(cause instanceof Error ? cause.message : String(cause))));
}

type ThreadCall = (args: { threadId: string }) => Promise<unknown>;
/** The part of bb's SDK the actions use; hooks/usePeer.ts sends each call to the laptop that owns the thread. */
export interface ThreadsApi {
  markRead: ThreadCall;
  markUnread: ThreadCall;
  archive: ThreadCall;
  unarchive: ThreadCall;
}

export interface ThreadOpsDeps {
  sdk: { threads: ThreadsApi };
  update: PrefsState["update"];
  /** Reads the thread at call time: it carries the server's `latestAttentionAt`. */
  thread: (id: string) => ThreadLike | undefined;
  prefs: () => SidebarPrefs | null;
  t: Dict;
  /** Reports a failed action to the user. */
  report: (work: Promise<unknown>) => void;
}

export function createThreadOps(deps: ThreadOpsDeps): ThreadOps {
  const { sdk, update, thread, prefs, t, report } = deps;
  const previousPostpone = (id: string): Postponed | undefined => prefs()?.postponed[id];
  const closable = (row: ThreadLike): boolean => {
    const state = threadState(row, previousPostpone(row.id), prefs()?.closed[row.id]);
    // A thread kept in «Ждут тебя» after it was read closes like the state it shows.
    return canClose(row, state === "done" ? (keptStore.remembered(row.id) ?? state) : state);
  };
  return {
    postpone: (id) => {
      const row = thread(id);
      if (row === undefined) return;
      const previous = previousPostpone(id);
      update((p) => postponeThread(p, row));
      undoStore.offer({
        label: t.undoPostponed,
        run: () => update((p) => (previous === undefined ? unpostponeThread(p, id) : { ...p, postponed: { ...p.postponed, [id]: previous } })),
      });
    },
    unpostpone: (id) => update((p) => unpostponeThread(p, id)),
    close: (id) => {
      const row = thread(id);
      if (row === undefined || !closable(row)) return;
      const previous = previousPostpone(id);
      const own = threadState(row, undefined, undefined);
      const previousClosed = prefs()?.closed[id];
      const wasUnread = row.isUnread;
      const reading = sdk.threads.markRead({ threadId: id });
      report(reading);
      update((p) => closeThread(p, row, own));
      keptStore.close(id);
      // Undo restores the earlier close mark and a dropped postpone, and makes an unread thread unread again once markRead has finished.
      undoStore.offer({
        label: t.undoClosed,
        run: () => {
          update((p) => undoCloseThread(p, id, previous, previousClosed));
          keptStore.reopen(id);
          if (wasUnread) report(reading.then(() => sdk.threads.markUnread({ threadId: id })));
        },
      });
    },
    archive: (id) => {
      report(sdk.threads.archive({ threadId: id }));
      undoStore.offer({ label: t.undoArchived, run: () => report(sdk.threads.unarchive({ threadId: id })) });
    },
    unarchive: (id) => report(sdk.threads.unarchive({ threadId: id })),
    canClose: (id) => {
      const row = thread(id);
      return row !== undefined && closable(row);
    },
  };
}

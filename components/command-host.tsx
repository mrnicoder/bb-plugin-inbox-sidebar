// Palette commands and their shortcuts. `run` is not a React hook, so an app-wide headless component
// publishes the live data (waiting threads, actions) that the commands read.
import { useEffect, useMemo, useState } from "react";
import { experimental_useSidebarThreads, useBbNavigate, useSidebarThreadDraftIds } from "@get-bb/plugin-sdk/app";
import type { PluginAppBuilder } from "@get-bb/plugin-sdk/app";
import { createThreadOps, reportFailure } from "../hooks/thread-ops.ts";
import type { ThreadOps } from "../hooks/thread-ops.ts";
import { useBackground } from "../hooks/useBackground.ts";
import { usePendingOpen, useThreadsApi } from "../hooks/usePeer.ts";
import { usePrefs } from "../hooks/usePrefs.ts";
import { useT } from "../hooks/useT.ts";
import { DICTS, browserLanguage, resolveLanguage } from "../lib/i18n.ts";
import { liveStates, useKeptThread } from "../lib/kept-store.ts";
import { inboxSections } from "../lib/model.ts";
import { nextAfter } from "../lib/nav.ts";

const TICK_MS = 60_000;

interface Live {
  /** Ids of the threads that wait for the user, in the sidebar's order. */
  waiting: readonly string[];
  /** Live (not archived) threads the commands may act on. */
  known: ReadonlySet<string>;
  ops: ThreadOps;
  open: (threadId: string) => void;
}

let live: Live | null = null;

export function CommandHost() {
  const t = useT();
  const { prefs, update } = usePrefs((work) => reportFailure(t, work));
  const sdk = useThreadsApi();
  usePendingOpen();
  const navigate = useBbNavigate();
  const data = experimental_useSidebarThreads();
  const draftIds = useSidebarThreadDraftIds();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  const counted = useBackground(data.threads);
  const threads = useMemo(() => counted.filter((thread) => !thread.isHidden && !thread.isArchived), [counted]);
  // Also commits the memory of the kept thread: the sidebar, which does the same, is not mounted on a phone.
  const states = useMemo(
    () => (prefs === null || data.status === "loading" ? null : liveStates(threads, prefs, now)),
    [threads, prefs, data.status, now],
  );
  const kept = useKeptThread(states, null, data.status === "ready");
  const waiting = useMemo(
    () => (prefs === null ? [] : inboxSections(threads, data.projects, prefs, "", draftIds, now, undefined, kept).waiting.map((item) => item.thread.id)),
    [threads, data.projects, prefs, draftIds, now, kept],
  );
  useEffect(() => {
    const byId = new Map(threads.map((thread) => [thread.id, thread]));
    live = {
      waiting,
      known: new Set(byId.keys()),
      ops: createThreadOps({
        sdk,
        update,
        thread: (id) => byId.get(id),
        prefs: () => prefs,
        t,
        report: (work) => reportFailure(t, work),
      }),
      open: (threadId) => navigate.toThread(threadId),
    };
    return () => {
      live = null;
    };
  }, [threads, waiting, sdk, update, prefs, t, navigate]);
  return null;
}

/** Commands for the palette (Mod+Shift+P) with default shortcuts; the user can rebind every one. */
export function registerCommands(app: PluginAppBuilder): void {
  // Registration texts are static strings, so they follow the `auto` rule, not the `language` setting.
  const t = DICTS[resolveLanguage("auto", browserLanguage())];
  const canAct = (threadId: string | null): threadId is string => threadId !== null && live?.known.has(threadId) === true;
  app.commands.register({
    id: "next-waiting",
    title: t.cmdNext,
    defaultShortcut: { key: "j", mod: true, shift: true },
    isAvailable: () => (live?.waiting.length ?? 0) > 0,
    run: ({ threadId }) => {
      const next = live === null ? null : nextAfter(live.waiting, threadId);
      if (next !== null) live?.open(next);
    },
  });
  app.commands.register({
    id: "postpone-current",
    title: t.cmdPostpone,
    defaultShortcut: { key: "h", mod: true, shift: true },
    isAvailable: ({ threadId }) => canAct(threadId),
    run: ({ threadId }) => {
      if (canAct(threadId)) live?.ops.postpone(threadId);
    },
  });
  app.commands.register({
    id: "close-current",
    title: t.cmdClose,
    defaultShortcut: { key: "e", mod: true, shift: true },
    isAvailable: ({ threadId }) => canAct(threadId) && live?.ops.canClose(threadId) === true,
    run: ({ threadId }) => {
      if (canAct(threadId)) live?.ops.close(threadId);
    },
  });
  app.commands.register({
    id: "archive-current",
    title: t.cmdArchive,
    defaultShortcut: { key: "y", mod: true, shift: true },
    isAvailable: ({ threadId }) => canAct(threadId),
    run: ({ threadId }) => {
      if (canAct(threadId)) live?.ops.archive(threadId);
    },
  });
}

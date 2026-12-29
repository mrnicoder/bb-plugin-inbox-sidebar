// Inbox Sidebar actions in every bb thread menu: the header «…», the row «…» and right-click.
import { useMemo } from "react";
import { experimental_useSidebarThreads } from "@get-bb/plugin-sdk/app";
import type { PluginAppBuilder } from "@get-bb/plugin-sdk/app";
import { createThreadOps, reportFailure } from "../hooks/thread-ops.ts";
import { useBackground } from "../hooks/useBackground.ts";
import { useT } from "../hooks/useT.ts";
import { useThreadsApi } from "../hooks/usePeer.ts";
import { usePrefs } from "../hooks/usePrefs.ts";
import { DICTS, browserLanguage, resolveLanguage } from "./i18n.ts";
import { useKeptVersion } from "./kept-store.ts";
import { threadState } from "./model.ts";
import { requestStyle } from "./style-store.ts";

const GROUP = "5_sidebar";

// bb calls `useData` once for the whole app (not per menu or per row), so each registration below costs one
// `experimental_useSidebarThreads()` subscription. The menu target has no `latestAttentionAt`, so the full
// sidebar thread is looked up by id; the actions then run through the same `createThreadOps` as the row buttons.
// `useData` is a React hook, so menu labels follow the `language` setting; `title` is static (the quick-action picker) and follows `auto`.
function useActionData() {
  const t = useT();
  const { prefs, update } = usePrefs((work) => reportFailure(t, work));
  const sdk = useThreadsApi();
  const threads = useBackground(experimental_useSidebarThreads().threads);
  const keptVersion = useKeptVersion();
  return useMemo(() => {
    const byId = new Map(threads.map((thread) => [thread.id, thread]));
    const ops = createThreadOps({
      sdk,
      update,
      thread: (id) => byId.get(id),
      prefs: () => prefs,
      t,
      report: (work) => reportFailure(t, work),
    });
    return { prefs, t, byId, ops };
  }, [prefs, update, sdk, t, threads, keptVersion]);
}

export function registerThreadActions(app: PluginAppBuilder): void {
  const staticT = DICTS[resolveLanguage("auto", browserLanguage())];
  app.slots.experimental_threadAction({
    id: "postpone",
    title: staticT.postpone,
    icon: "Clock",
    group: GROUP,
    order: 1,
    useData: useActionData,
    item: ({ thread, data }) => {
      if (thread.archivedAt !== null) return null;
      const row = data.byId.get(thread.id);
      const prefs = data.prefs;
      const disabled = prefs === null || row === undefined;
      const state = disabled ? undefined : threadState(row, prefs.postponed[row.id], prefs.closed[row.id]);
      if (state === "postponed") {
        return { label: data.t.unpostpone, icon: "RotateCcw", disabled, run: () => data.ops.unpostpone(thread.id) };
      }
      return { label: data.t.postpone, icon: "Clock", disabled, run: () => data.ops.postpone(thread.id) };
    },
  });
  app.slots.experimental_threadAction({
    id: "close",
    title: staticT.close,
    icon: "Check",
    group: GROUP,
    order: 2,
    useData: useActionData,
    item: ({ thread, data }) => {
      if (thread.archivedAt !== null) return null;
      if (data.prefs === null || !data.ops.canClose(thread.id)) return null;
      return { label: data.t.close, icon: "Check", run: () => data.ops.close(thread.id) };
    },
  });
  app.slots.experimental_threadAction({
    id: "project-style",
    title: staticT.projectStyleMenu,
    icon: "Palette",
    group: GROUP,
    order: 3,
    useData: useT,
    item: ({ thread, data }) => ({ label: data.projectStyleMenu, icon: "Palette", run: () => requestStyle(thread.projectId) }),
  });
}

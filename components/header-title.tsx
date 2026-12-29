import { useLayoutEffect, useState } from "react";
import { Plus } from "lucide-react";
import { experimental_ProviderIcon as ProviderIcon, experimental_useProviders, experimental_useSidebarThreads, useBbNavigate, useSdk, useSidebarSplitLayout } from "@get-bb/plugin-sdk/app";
import type { ExperimentalThreadHeaderTitleProps } from "@get-bb/plugin-sdk/app";
import { reportFailure } from "../hooks/thread-ops.ts";
import { useLimits } from "../hooks/useLimits.ts";
import { usePrefs } from "../hooks/usePrefs.ts";
import { useT } from "../hooks/useT.ts";
import { keptStore } from "../lib/kept-store.ts";
import { projectChips, renameAfterFailure } from "../lib/model.ts";
import type { RenameDraft } from "../lib/model.ts";
import { Chip } from "./chip.tsx";
import { ColoredProviderIcon } from "./provider-icon.tsx";
import { Tip } from "./tip.tsx";
import { requestStyle } from "../lib/style-store.ts";

const LIFECYCLES = ["active", "archived"] as const;

/** Thread header: project icon and name, then the thread title with more room than bb's own. */
export function HeaderTitle({ threadId, projectId }: ExperimentalThreadHeaderTitleProps) {
  const { prefs } = usePrefs();
  const { coloredProviderIcons } = useLimits();
  // A layout effect runs before the commits of CommandHost and the list: a thread that opens and turns read at once is not lost.
  // A split screen mounts one header per pane; only the focused pane's thread is the open one. Null: no split.
  const split = useSidebarSplitLayout();
  const focused = split === null || split.panes.some((pane) => pane.isFocused && pane.threadId === threadId);
  useLayoutEffect(() => {
    if (focused) keptStore.open(threadId);
  }, [threadId, focused]);
  const t = useT();
  const data = experimental_useSidebarThreads({ experimental_lifecycles: LIFECYCLES });
  const project = data.projects.find((p) => p.id === projectId);
  const providers = experimental_useProviders();
  const thread = data.threads.find((t) => t.id === threadId);
  const title = thread?.displayTitle ?? "";
  const provider = thread === undefined ? undefined : providers.providers.find((p) => p.id === thread.providerId);
  const chip = project === undefined || prefs === null ? undefined : projectChips(data.projects, prefs).get(project.id);
  const sdk = useSdk();
  const navigate = useBbNavigate();
  // bb does not start its rename from a plugin title, so the header edits in place.
  const [stored, setDraft] = useState<RenameDraft | null>(null);
  const draft = stored?.threadId === threadId ? stored : null;
  const save = () => {
    const typed = draft?.text ?? "";
    const next = typed.trim();
    setDraft(null);
    if (next === "" || next === title) return;
    const saving = sdk.threads.update({ threadId, title: next });
    reportFailure(t, saving);
    saving.catch(() => setDraft((current) => renameAfterFailure(current, threadId, typed)));
  };
  return (
    <div className="flex w-full min-w-0 flex-1 items-center gap-1.5 text-sm">
      {chip !== undefined || project !== undefined ? (
        <Tip label={t.tipStyle}>
          <button
            type="button"
            // The visible project name leads the accessible name (the name itself hides on phone widths).
            aria-label={project === undefined ? t.projectStyle : `${project.name} — ${t.projectStyle}`}
            onClick={() => requestStyle(projectId)}
            className="flex min-w-0 shrink-[4] items-center gap-1.5 rounded px-1 hover:bg-accent"
          >
            {chip !== undefined && <Chip chip={chip} className="size-4 shrink-0" />}
            {/* Narrow header: the project name gives way first and hides on phone-width screens; the icon stays. */}
            {project !== undefined && <span className="min-w-[1.5rem] truncate font-medium max-sm:hidden">{project.name}</span>}
          </button>
        </Tip>
      ) : null}
      {projectId !== undefined && projectId !== "" && (
        <Tip label={t.projectNewThread}>
          <button
            type="button"
            aria-label={t.projectNewThread}
            onClick={() => navigate.toCompose({ projectId, focusPrompt: true })}
            className="flex shrink-0 items-center justify-center rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Plus className="size-4" aria-hidden="true" />
          </button>
        </Tip>
      )}
      {project !== undefined && <span className="shrink-0 text-muted-foreground max-sm:hidden">›</span>}
      {draft === null ? (
        <button
          type="button"
          title={t.renameHint(title)}
          onClick={() => setDraft({ threadId, text: title, reopened: false })}
          className="min-w-0 truncate rounded border border-transparent px-1 text-left hover:bg-accent"
        >
          {title}
        </button>
      ) : (
        // A hidden copy of the text sizes the cell, so the field is as wide as the title and still shrinks with the header.
        <span className="inline-grid min-w-0">
          <span aria-hidden="true" className="invisible col-start-1 row-start-1 overflow-hidden whitespace-pre border px-1">
            {draft.text || " "}
          </span>
          <input
            autoFocus={!draft.reopened}
            aria-label={t.threadTitle}
            value={draft.text}
            onChange={(event) => setDraft({ ...draft, text: event.target.value })}
            onFocus={(event) => event.target.select()}
            onBlur={save}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") setDraft(null);
            }}
            className="col-start-1 row-start-1 w-full min-w-0 rounded border border-input bg-background px-1 text-sm outline-none focus:ring-1 focus:ring-ring"
          />
        </span>
      )}
      {provider !== undefined && (
        <span className="ml-auto flex shrink-0 items-center pl-1" title={provider.displayName}>
          {coloredProviderIcons ? (
            <ColoredProviderIcon provider={provider} picked={prefs?.providerIcons[provider.id]} className="size-4" />
          ) : (
            <span data-bbs-raw-provider-icon="" className="inline-flex">
              <ProviderIcon providerKind="agent" provider={provider} className="size-4" aria-label={provider.displayName} />
            </span>
          )}
        </span>
      )}
    </div>
  );
}

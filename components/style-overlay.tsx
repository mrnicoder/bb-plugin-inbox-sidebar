import { experimental_useSidebarThreads } from "@get-bb/plugin-sdk/app";
import { reportFailure } from "../hooks/thread-ops.ts";
import { usePeer } from "../hooks/usePeer.ts";
import { usePrefs } from "../hooks/usePrefs.ts";
import { useT } from "../hooks/useT.ts";
import { projectChips, setProjectStyle } from "../lib/model.ts";
import { mergeProjects } from "../lib/peer.ts";
import { requestStyle, useStyleRequest } from "../lib/style-store.ts";
import { StyleDialog } from "./style-dialog.tsx";

/** App-wide host of the «Иконка и цвет» window: the sidebar, the header and thread menus open it. */
export function StyleOverlay() {
  const projectId = useStyleRequest();
  const t = useT();
  const { prefs, update } = usePrefs((work) => reportFailure(t, work));
  const data = experimental_useSidebarThreads();
  const projects = mergeProjects(data.projects, usePeer().peer);
  const project = projectId === null ? undefined : projects.find((p) => p.id === projectId);
  if (prefs === null || project === undefined) return null;
  const chips = projectChips(projects, prefs);
  const usedBy = new Map<string, string[]>();
  for (const other of projects) {
    const chip = chips.get(other.id);
    if (chip !== undefined && other.id !== project.id) usedBy.set(chip.icon, [...(usedBy.get(chip.icon) ?? []), other.name]);
  }
  return (
    <StyleDialog
      project={project}
      style={prefs.projectStyle[project.id] ?? {}}
      current={chips.get(project.id)?.icon ?? ""}
      usedBy={usedBy}
      onChange={(style) => update((p) => setProjectStyle(p, project.id, style))}
      onClose={() => requestStyle(null)}
    />
  );
}

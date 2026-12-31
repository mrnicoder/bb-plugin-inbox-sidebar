import { useSettings } from "@get-bb/plugin-sdk/app";
import { LIMIT_DEFAULTS, SECTION_IDS, sectionCollapsed } from "../lib/model.ts";
import type { LimitKey, SectionId } from "../lib/model.ts";

/** The list limits, the two highlight levels, the current-project, open-thread, stripe, provider-icon and finished-child switches and the per-section «collapsed by default» flags from plugin settings; the defaults while settings load. */
export function useLimits(): Record<LimitKey, number> & { highlightCurrentProject: boolean; highlightCurrentThread: boolean; highlightStripe: boolean; coloredProviderIcons: boolean; childThreadsUnread: boolean; collapsed: Record<SectionId, boolean> } {
  const { values } = useSettings();
  const read = (key: LimitKey): number => {
    const value = values?.[key];
    return typeof value === "number" ? value : LIMIT_DEFAULTS[key];
  };
  return {
    projectVisible: read("projectVisible"),
    waitingVisible: read("waitingVisible"),
    workingVisible: read("workingVisible"),
    sectionVisible: read("sectionVisible"),
    moreStep: read("moreStep"),
    recentVisible: read("recentVisible"),
    highlightCurrentProject: values?.highlightCurrentProject !== false,
    highlightCurrentThread: values?.highlightCurrentThread !== false,
    highlightStripe: values?.highlightStripe !== false,
    highlightProjectLevel: read("highlightProjectLevel"),
    highlightThreadLevel: read("highlightThreadLevel"),
    coloredProviderIcons: values?.coloredProviderIcons !== false,
    childThreadsUnread: values?.childThreadsUnread !== false,
    collapsed: Object.fromEntries(SECTION_IDS.map((id) => [id, sectionCollapsed(values, id)])) as Record<SectionId, boolean>,
  };
}

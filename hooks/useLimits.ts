import { useSettings } from "@get-bb/plugin-sdk/app";
import { LIMIT_DEFAULTS, SECTION_IDS, sectionCollapsed } from "../lib/model.ts";
import type { LimitKey, SectionId } from "../lib/model.ts";

/** The list limits and the per-section «collapsed by default» flags from plugin settings; the defaults while settings load. */
export function useLimits(): Record<LimitKey, number> & { collapsed: Record<SectionId, boolean> } {
  const { values } = useSettings();
  const read = (key: LimitKey): number => {
    const value = values?.[key];
    return typeof value === "number" ? value : LIMIT_DEFAULTS[key];
  };
  return {
    projectVisible: read("projectVisible"),
    sectionVisible: read("sectionVisible"),
    moreStep: read("moreStep"),
    recentVisible: read("recentVisible"),
    collapsed: Object.fromEntries(SECTION_IDS.map((id) => [id, sectionCollapsed(values, id)])) as Record<SectionId, boolean>,
  };
}

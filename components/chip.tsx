import { cn } from "@/lib/utils";
import type { ProjectChip } from "../lib/model.ts";
import { PROJECT_ICON_COMPONENTS } from "./project-icons.tsx";

/** The project's line glyph tinted in its colour. */
export function Chip({ chip, className }: { chip: ProjectChip; className?: string }) {
  const Glyph = PROJECT_ICON_COMPONENTS[chip.icon];
  return <Glyph aria-hidden="true" className={cn("shrink-0", className)} style={{ color: chip.color }} strokeWidth={2} />;
}

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "../hooks/useT.ts";
import { PROJECT_ICON_COMPONENTS } from "./project-icons.tsx";
import { cn } from "@/lib/utils";
import type { ProjectLike, ProjectStyle } from "../lib/model.ts";
import { PROJECT_ICONS, PROJECT_SWATCHES } from "../lib/model.ts";

/** Icon grid, colour swatches and «Сбросить» for one project. Saves on every click. */
export function StyleDialog({
  project,
  style,
  current,
  usedBy,
  onChange,
  onClose,
}: {
  project: ProjectLike;
  style: ProjectStyle;
  /** The icon shown now (custom or automatic). */
  current: string;
  /** Icon → name of the other project that shows it. */
  usedBy: ReadonlyMap<string, readonly string[]>;
  onChange: (style: ProjectStyle) => void;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="left-4 top-14 w-[calc(100%-2rem)] max-w-sm translate-x-0 translate-y-0">
        <DialogHeader>
          <DialogTitle>{t.styleTitle}</DialogTitle>
          <DialogDescription>{project.name}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-8 gap-1" role="group" aria-label={t.styleIcon}>
          {PROJECT_ICONS.map((name) => (
            <button
              key={name}
              type="button"
              aria-label={usedBy.has(name) ? `${t.styleIconName(name)}. ${t.styleUsedBy(usedBy.get(name) ?? [])}` : t.styleIconName(name)}
              aria-pressed={current === name}
              onClick={() => onChange({ ...style, icon: name })}
              className={cn(
                "group relative flex size-8 items-center justify-center rounded hover:bg-accent",
                current === name && "bg-accent ring-1 ring-foreground/40",
              )}
            >
              {(() => { const Glyph = PROJECT_ICON_COMPONENTS[name]; return <Glyph className={cn("size-4", usedBy.has(name) && current !== name && "opacity-35")} aria-hidden="true" />; })()}
              {usedBy.has(name) && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-left text-xs text-popover-foreground shadow-md group-hover:block"
                >
                  {usedBy.get(name)?.map((project) => <span key={project} className="block">{project}</span>)}
                </span>
              )}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-6 gap-2" role="group" aria-label={t.styleColor}>
          {PROJECT_SWATCHES.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={t.styleColorName(color)}
              aria-pressed={style.color === color}
              onClick={() => onChange({ ...style, color })}
              className={cn(
                "size-6 rounded-md ring-offset-2 ring-offset-background",
                style.color === color && "ring-2 ring-foreground",
              )}
              style={{ background: color }}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() => onChange({})}
          className="justify-self-start rounded px-2 py-1 text-sm hover:bg-accent"
        >
          {t.styleReset}
        </button>
      </DialogContent>
    </Dialog>
  );
}

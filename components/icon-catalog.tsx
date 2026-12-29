import { useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useT } from "../hooks/useT.ts";
import { PROVIDER_ICON_VARIANTS, searchProviderIcons } from "../lib/provider-icons.ts";
import type { ProviderIconChoice } from "../lib/provider-icons.ts";
import { CatalogIcon } from "./provider-icon.tsx";

const cell = "flex min-w-0 items-center gap-2 text-xs";

/** Every provider icon with a search field. With `onPick` the icons are buttons and «Auto» (undefined) comes first. */
export function IconCatalog({ picked, onPick, className }: {
  picked?: string;
  onPick?: (id: string | undefined) => void;
  className?: string;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const ids = searchProviderIcons(query);
  const pickCell = cn(cell, "min-h-9 rounded-md px-1.5 text-left hover:bg-accent aria-pressed:bg-accent max-md:pointer-coarse:min-h-11");
  return (
    <div className="flex flex-col gap-2">
      <Input
        type="search"
        aria-label={t.settingsProviderIconsSearch}
        placeholder={t.settingsProviderIconsSearch}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className={cn("grid grid-cols-2 gap-x-3 gap-y-2", className)}>
        {onPick === undefined ? null : (
          <button type="button" aria-pressed={picked === undefined} className={pickCell} onClick={() => onPick(undefined)}>
            {t.settingsProviderIconsAuto}
          </button>
        )}
        {ids.map((id) => {
          const content = (
            <>
              <CatalogIcon icon={PROVIDER_ICON_VARIANTS.get(id) as ProviderIconChoice} label={id} className="size-5" />
              <span className="min-w-0 break-words">{id}</span>
            </>
          );
          return onPick === undefined ? (
            <div key={id} className={cell} title={id}>{content}</div>
          ) : (
            <button key={id} type="button" aria-label={id} aria-pressed={picked === id} title={id} className={pickCell} onClick={() => onPick(id)}>
              {content}
            </button>
          );
        })}
      </div>
      {ids.length === 0 ? <span className="text-xs text-muted-foreground">{t.nothingFound}</span> : null}
    </div>
  );
}

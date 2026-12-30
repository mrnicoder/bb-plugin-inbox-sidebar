import { useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useT } from "../hooks/useT.ts";
import { PROVIDER_ICON_VARIANTS, searchProviderIcons } from "../lib/provider-icons.ts";
import type { ProviderIconChoice } from "../lib/provider-icons.ts";
import { CatalogIcon } from "./provider-icon.tsx";

const cell = "flex min-w-0 items-center gap-2 text-xs max-md:gap-1";
/** On a phone bb raises `text-xs` to 14 px; there the longest id, `githubcopilot-api`, fits a 375 px screen in two columns only at 13 px and with small gaps. */
const phoneText = "max-md:pointer-coarse:[--text-xs:0.8125rem]";

/**
 * Every provider icon with a search field, grouped by brand: the subscription icon and its API variant (`<brand>-api`).
 * The list reads down its columns, the API variant right under the icon, all rows alike. The picker (`onPick`: the icons are buttons, «Auto» (undefined) comes first)
 * gives a brand one row with the API variant on the right (on a phone in the wider column: its icon and its id are longer); there a variant the brand or the search lacks leaves its place empty.
 */
export function IconCatalog({ picked, onPick, className }: {
  picked?: string;
  onPick?: (id: string | undefined) => void;
  className?: string;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const ids = searchProviderIcons(query);
  const pickCell = cn(cell, "min-h-9 rounded-md px-1.5 text-left hover:bg-accent aria-pressed:bg-accent max-md:pointer-coarse:min-h-11");
  const brands = new Map<string, [subscription?: string, api?: string]>();
  for (const id of ids) {
    const brand = id.replace(/-api$/, "");
    const pair = brands.get(brand) ?? [];
    pair[id === brand ? 0 : 1] = id;
    brands.set(brand, pair);
  }
  const variant = (id: string) => {
    const content = (
      <>
        <CatalogIcon icon={PROVIDER_ICON_VARIANTS.get(id) as ProviderIconChoice} label={id} className="size-5" />
        <span className="min-w-0 break-words">{id}</span>
      </>
    );
    return onPick === undefined ? (
      <div key={id} className={cn(cell, "min-h-7")} title={id}>{content}</div>
    ) : (
      <button key={id} type="button" aria-label={id} aria-pressed={picked === id} title={id} className={pickCell} onClick={() => onPick(id)}>
        {content}
      </button>
    );
  };
  return (
    <div className="flex flex-col gap-2">
      <Input
        type="search"
        aria-label={t.settingsProviderIconsSearch}
        placeholder={t.settingsProviderIconsSearch}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className={cn(phoneText, onPick === undefined ? "columns-2 gap-x-3 max-md:gap-x-2" : "flex flex-col gap-1", className)}>
        {onPick === undefined ? null : (
          <button type="button" aria-pressed={picked === undefined} className={cn(pickCell, "shrink-0")} onClick={() => onPick(undefined)}>
            {t.settingsProviderIconsAuto}
          </button>
        )}
        {[...brands].map(([brand, [subscription, api]]) => (
          <div key={brand} data-brand={brand} className={onPick === undefined ? "break-inside-avoid" : "grid shrink-0 grid-cols-2 gap-x-3 max-md:grid-cols-[5fr_7fr] max-md:gap-x-1"}>
            {subscription !== undefined ? variant(subscription) : onPick === undefined ? null : <span />}
            {api !== undefined ? variant(api) : onPick === undefined ? null : <span />}
          </div>
        ))}
      </div>
      {ids.length === 0 ? <span className="text-xs text-muted-foreground">{t.nothingFound}</span> : null}
    </div>
  );
}

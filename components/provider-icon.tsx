import { useId } from "react";
import { experimental_ProviderIcon as ProviderIcon } from "@get-bb/plugin-sdk/app";
import type { ExperimentalProviderIconProps } from "@get-bb/plugin-sdk/app";
import { cn } from "@/lib/utils";
import {
  API_BADGE_COLORS,
  PROVIDER_ICON_ENTRIES,
  isApiProvider,
  namespaceSvgIds,
  resolveProviderIconKey,
} from "../lib/provider-icons.ts";
import type { ProviderIconEntry, ProviderLike } from "../lib/provider-icons.ts";

interface ColoredProviderIconProps {
  provider: ExperimentalProviderIconProps["provider"] & ProviderLike;
  className?: string;
}

function apiBadgeStyle(color: string): React.CSSProperties {
  if (color === "currentColor") {
    return {
      color: "currentColor",
      backgroundColor: "color-mix(in srgb, currentColor 12%, transparent)",
      boxShadow: "inset 0 0 0 1px color-mix(in srgb, currentColor 32%, transparent)",
    };
  }
  return {
    color,
    backgroundColor: `${color}24`,
    boxShadow: `inset 0 0 0 1px ${color}59`,
  };
}

/**
 * Renders the matched official AI provider logo in the thread header,
 * adapting monochrome marks (OpenAI/Codex, Grok, xAI) via `currentColor`,
 * adding an `API` badge for API/BYOK variants of dual-mode providers,
 * and falling back to bb's built-in ProviderIcon for unknown providers.
 */
export function ColoredProviderIcon({ provider, className }: ColoredProviderIconProps) {
  const uid = useId();
  const key = resolveProviderIconKey(provider);
  if (key === null) {
    return (
      <ProviderIcon
        providerKind="agent"
        provider={provider}
        className={className}
        aria-label={provider.displayName}
      />
    );
  }
  const entry: ProviderIconEntry = PROVIDER_ICON_ENTRIES[key];
  const badgeText = entry.badgeText ?? (isApiProvider(provider, key) ? "API" : undefined);
  const badgeColor = API_BADGE_COLORS[key] ?? "#D97757";
  const markup = { __html: namespaceSvgIds(entry, uid) };
  const glyph =
    entry.tile !== undefined ? (
      <span
        className={cn("inline-flex shrink-0 items-center justify-center rounded-[4px] p-[2px]", className)}
        style={{ backgroundColor: entry.tile }}
        aria-hidden={badgeText !== undefined ? true : undefined}
        role={badgeText === undefined ? "img" : undefined}
        aria-label={badgeText === undefined ? provider.displayName : undefined}
      >
        <svg
          viewBox="0 0 24 24"
          className="block size-full"
          fill={entry.fill}
          fillRule={entry.evenOdd ? "evenodd" : undefined}
          dangerouslySetInnerHTML={markup}
        />
      </span>
    ) : (
      <svg
        viewBox="0 0 24 24"
        className={cn("block shrink-0", className)}
        fill={entry.fill}
        fillRule={entry.evenOdd ? "evenodd" : undefined}
        aria-hidden={badgeText !== undefined ? true : undefined}
        role={badgeText === undefined ? "img" : undefined}
        aria-label={badgeText === undefined ? provider.displayName : undefined}
        dangerouslySetInnerHTML={markup}
      />
    );

  if (badgeText === undefined) return glyph;
  return (
    <span className="inline-flex shrink-0 items-center gap-[3px]" role="img" aria-label={provider.displayName}>
      {glyph}
      <span
        aria-hidden="true"
        style={apiBadgeStyle(badgeColor)}
        className="rounded-[3px] px-[3px] py-[1px] text-[8.5px] font-bold leading-none tracking-[0.02em]"
      >
        {badgeText}
      </span>
    </span>
  );
}

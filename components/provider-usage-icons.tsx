import { useEffect, useMemo } from "react";
import { experimental_useProviders } from "@get-bb/plugin-sdk/app";
import { useLimits } from "../hooks/useLimits.ts";
import { usePrefs } from "../hooks/usePrefs.ts";
import { buildProviderIconsCss } from "../lib/provider-icons.ts";

const STYLE_ID = "bbs-provider-icons-css";

/**
 * Injects a pure-CSS stylesheet that replaces bb's monochrome provider logos in host surfaces
 * (such as the Provider Usage panel and its top filter tabs) without mutating React-owned DOM.
 * Disabled and removed immediately when the `coloredProviderIcons` setting is turned off.
 */
export function ProviderUsageIcons() {
  const { coloredProviderIcons } = useLimits();
  const { prefs } = usePrefs();
  const picked = prefs?.providerIcons;
  const { providers } = experimental_useProviders();
  const css = useMemo(
    () => (coloredProviderIcons ? buildProviderIconsCss(providers, picked) : ""),
    [coloredProviderIcons, providers, picked],
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    const existing = document.getElementById(STYLE_ID);
    if (css === "") {
      existing?.remove();
      return;
    }
    const style = existing instanceof HTMLStyleElement ? existing : document.createElement("style");
    if (style !== existing) {
      style.id = STYLE_ID;
      document.head.appendChild(style);
    }
    if (style.textContent !== css) style.textContent = css;
    return () => {
      style.remove();
    };
  }, [css]);

  return null;
}

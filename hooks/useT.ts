import { useSettings } from "@get-bb/plugin-sdk/app";
import { DICTS, browserLanguage, resolveLanguage } from "../lib/i18n.ts";
import type { Dict } from "../lib/i18n.ts";

/** Strings in the language chosen in plugin settings; while settings load, the `auto` rule applies. */
export function useT(): Dict {
  const settings = useSettings();
  return DICTS[resolveLanguage(settings.values?.language, browserLanguage())];
}

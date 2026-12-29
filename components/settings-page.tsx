import { useState } from "react";
import { experimental_ProviderIcon as ProviderIcon, experimental_useProviders, experimental_useRpcMutation, useSettings } from "@get-bb/plugin-sdk/app";
import { Input } from "@/components/ui/input";
import { useLimits } from "../hooks/useLimits.ts";
import { useT } from "../hooks/useT.ts";
import { limitSchema, rpcContract } from "../lib/contract.ts";
import { LANGUAGE_SETTINGS } from "../lib/i18n.ts";
import { LIMIT_DEFAULTS, LIMIT_RANGES, SECTION_COLLAPSED_DEFAULTS, SECTION_IDS, SECTION_TITLE_KEYS, collapsedKey } from "../lib/model.ts";
import type { CollapsedKey, LimitKey, SectionId } from "../lib/model.ts";
import type { ProviderIconEntry } from "../lib/provider-icons.ts";
import { API_BADGE_COLORS, PROVIDER_ICON_ENTRIES, PROVIDER_ICON_KEYS, isApiProvider, resolveProviderIconKey } from "../lib/provider-icons.ts";
import { ColoredProviderIcon } from "./provider-icon.tsx";

const LIMIT_KEYS = ["sectionVisible", "moreStep"] as const satisfies readonly LimitKey[];
const ALL_LIMIT_KEYS = ["projectVisible", ...LIMIT_KEYS, "recentVisible"] as const satisfies readonly LimitKey[];

type FlagKey = CollapsedKey | "highlightCurrentProject" | "coloredProviderIcons";

const resetButton = "text-xs text-muted-foreground hover:text-foreground disabled:invisible";

function Field({ label, hint, children, onReset, canReset, resetLabel, error }: {
  label: string;
  hint: string;
  children: React.ReactNode;
  onReset: () => void;
  canReset: boolean;
  resetLabel: string;
  error: string | null;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        <button type="button" className={resetButton} disabled={!canReset} onClick={onReset}>
          {resetLabel}
        </button>
      </div>
      {children}
      <span className="text-xs text-muted-foreground">{hint}</span>
      {error === null ? null : (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}

/** Plugin settings page (bb navigation rail). Writes go through the `settings_set` RPC; `useSettings()` brings the result back. */
export function SettingsPage() {
  const t = useT();
  const limits = useLimits();
  const { values } = useSettings();
  const { providers } = experimental_useProviders();
  const mutation = experimental_useRpcMutation({ contract: rpcContract, method: "settings_set" });
  // Text being typed per field; absent = show the stored value.
  const [drafts, setDrafts] = useState<Partial<Record<LimitKey, string>>>({});
  const [errors, setErrors] = useState<Partial<Record<LimitKey | "language" | FlagKey, string>>>({});

  const save = async (key: LimitKey | "language" | FlagKey, patch: Parameters<typeof mutation.mutate>[0], done?: () => void) => {
    try {
      await mutation.mutate(patch);
      setErrors((e) => ({ ...e, [key]: undefined }));
      done?.();
    } catch (cause) {
      setErrors((e) => ({ ...e, [key]: t.settingsSaveFailed(cause instanceof Error ? cause.message : String(cause)) }));
    }
  };
  const clearDraft = (key: LimitKey) => setDrafts(({ [key]: _gone, ...rest }) => rest);

  const commit = (key: LimitKey) => {
    const text = drafts[key];
    if (text === undefined) return;
    const { min, max } = LIMIT_RANGES[key];
    const number = text.trim() === "" ? Number.NaN : Number(text);
    const parsed = limitSchema(key).safeParse(number);
    if (!parsed.success) {
      setErrors((e) => ({ ...e, [key]: t.settingsInvalid(min, max) }));
      return;
    }
    if (parsed.data === limits[key]) {
      setErrors((e) => ({ ...e, [key]: undefined }));
      clearDraft(key);
      return;
    }
    void save(key, { [key]: parsed.data }, () => clearDraft(key));
  };

  const labels: Record<LimitKey, { label: string; hint: string }> = {
    projectVisible: { label: t.settingsProjectVisible, hint: t.settingsProjectVisibleHint },
    sectionVisible: { label: t.settingsSectionVisible, hint: t.settingsSectionVisibleHint },
    recentVisible: { label: t.settingsRecentVisible, hint: t.settingsRecentVisibleHint },
    moreStep: { label: t.settingsMoreStep, hint: t.settingsMoreStepHint },
  };
  const language = typeof values?.language === "string" ? values.language : "auto";
  const sectionChanged = (id: SectionId) => limits.collapsed[id] !== SECTION_COLLAPSED_DEFAULTS[id];
  const anyChanged = SECTION_IDS.some(sectionChanged) || ALL_LIMIT_KEYS.some((key) => limits[key] !== LIMIT_DEFAULTS[key]) || !limits.highlightCurrentProject || !limits.coloredProviderIcons || language !== "auto";
  const matchedProviders = providers.flatMap((provider) => {
    const key = resolveProviderIconKey(provider);
    if (key === null) return [];
    const entry: ProviderIconEntry = PROVIDER_ICON_ENTRIES[key];
    return [{
      provider,
      key,
      isApi: entry.badgeText !== undefined || isApiProvider(provider, key),
      isAdaptive: entry.fill === "currentColor",
    }];
  });

  const limitField = (key: LimitKey) => {
    const { min, max } = LIMIT_RANGES[key];
    return (
      <Field
        key={key}
        label={labels[key].label}
        hint={`${labels[key].hint} (${t.settingsRange(min, max)}, ${LIMIT_DEFAULTS[key]})`}
        canReset={limits[key] !== LIMIT_DEFAULTS[key] || drafts[key] !== undefined}
        resetLabel={t.settingsReset}
        onReset={() => void save(key, { [key]: null }, () => clearDraft(key))}
        error={errors[key] ?? null}
      >
        <Input
          type="text"
          inputMode="numeric"
          aria-label={labels[key].label}
          value={drafts[key] ?? String(limits[key])}
          onChange={(event) => setDrafts((d) => ({ ...d, [key]: event.target.value }))}
          onBlur={() => commit(key)}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit(key);
          }}
        />
      </Field>
    );
  };

  const flagRow = (key: FlagKey, title: string, checked: boolean, changed: boolean) => (
    <div key={key} className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-current"
            aria-label={title}
            checked={checked}
            onChange={(event) => void save(key, { [key]: event.target.checked })}
          />
          {title}
        </label>
        <button type="button" className={resetButton} disabled={!changed} onClick={() => void save(key, { [key]: null })}>
          {t.settingsReset}
        </button>
      </div>
      {errors[key] === undefined ? null : (
        <span role="alert" className="text-xs text-destructive">
          {errors[key]}
        </span>
      )}
    </div>
  );

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-5 p-6">
      <Field
        label={t.settingsLanguage}
        hint={t.settingsLanguageHint}
        canReset={language !== "auto"}
        resetLabel={t.settingsReset}
        onReset={() => void save("language", { language: null })}
        error={errors.language ?? null}
      >
        <select
          aria-label={t.settingsLanguage}
          className="h-9 rounded-md border border-input bg-transparent px-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          value={language}
          onChange={(event) => void save("language", { language: event.target.value })}
        >
          {LANGUAGE_SETTINGS.map((value) => (
            <option key={value} value={value}>
              {value === "auto" ? t.settingsLanguageAuto : value === "en" ? "English" : "Русский"}
            </option>
          ))}
        </select>
      </Field>
      {limitField("projectVisible")}
      <div className="flex flex-col gap-1">
        {flagRow("highlightCurrentProject", t.settingsHighlightProject, limits.highlightCurrentProject, !limits.highlightCurrentProject)}
        <span className="text-xs text-muted-foreground">{t.settingsHighlightProjectHint}</span>
      </div>
      {LIMIT_KEYS.map(limitField)}
      <fieldset className="flex flex-col gap-4 rounded-md border border-input p-3">
        <legend className="px-1 text-xs font-medium text-muted-foreground">{t.settingsRecentGroup}</legend>
        {limitField("recentVisible")}
      </fieldset>
      <fieldset className="flex flex-col gap-2 rounded-md border border-input p-3">
        <legend className="px-1 text-xs font-medium text-muted-foreground">{t.settingsSectionsGroup}</legend>
        <span className="text-sm font-medium">{t.settingsCollapsedByDefault}</span>
        {SECTION_IDS.map((id) => flagRow(collapsedKey(id), t[SECTION_TITLE_KEYS[id]], limits.collapsed[id], sectionChanged(id)))}
        <span className="text-xs text-muted-foreground">{t.settingsCollapsedByDefaultHint}</span>
      </fieldset>
      <fieldset className="flex flex-col gap-3 rounded-md border border-input p-3">
        <legend className="px-1 text-xs font-medium text-muted-foreground">{t.settingsProviderIconsGroup}</legend>
        <div className="flex flex-col gap-1">
          {flagRow("coloredProviderIcons", t.settingsProviderIcons, limits.coloredProviderIcons, !limits.coloredProviderIcons)}
          <span className="text-xs text-muted-foreground">{t.settingsProviderIconsHint}</span>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">{t.settingsProviderIconsChanged}</span>
          {matchedProviders.length === 0 ? (
            <span className="text-xs text-muted-foreground">{t.settingsProviderIconsNone}</span>
          ) : (
            <div className="flex flex-col gap-1.5">
              {matchedProviders.map(({ provider, key, isApi, isAdaptive }) => (
                <div
                  key={provider.id}
                  className="flex items-center gap-2 rounded border border-input/70 px-2.5 py-1.5 text-xs"
                >
                  <span
                    data-bbs-raw-provider-icon=""
                    className="inline-flex size-5 shrink-0 items-center justify-center rounded bg-muted/50"
                    title="bb"
                  >
                    <ProviderIcon providerKind="agent" provider={provider} className="size-4" aria-label={provider.displayName} />
                  </span>
                  <span aria-hidden="true" className="text-muted-foreground">→</span>
                  <span className="inline-flex shrink-0 items-center justify-center rounded bg-muted/50 px-1 py-0.5">
                    <ColoredProviderIcon provider={provider} className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{provider.displayName}</span>
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{key}</span>
                  {isApi && (
                    <span className="shrink-0 rounded bg-[#D97757]/15 px-1 py-0.5 text-[10px] font-medium text-[#D97757]">
                      {t.settingsProviderIconsApiTag}
                    </span>
                  )}
                  {isAdaptive && (
                    <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground">
                      {t.settingsProviderIconsAdaptiveTag}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
        <details className="text-xs">
          <summary className="cursor-pointer select-none text-muted-foreground hover:text-foreground">
            {t.settingsProviderIconsCatalog(PROVIDER_ICON_KEYS.length)}
          </summary>
          <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {PROVIDER_ICON_KEYS.map((key) => (
              <div
                key={key}
                className="flex items-center gap-1.5 rounded border border-input/60 px-2 py-1"
                title={key}
              >
                <ColoredProviderIcon provider={{ id: key, displayName: key }} className="size-4" />
                <span className="min-w-0 flex-1 truncate font-mono text-[10.5px]">{key}</span>
                {API_BADGE_COLORS[key] !== undefined && (
                  <span className="shrink-0 text-[9px] font-semibold text-muted-foreground">API</span>
                )}
              </div>
            ))}
          </div>
        </details>
      </fieldset>
      <button
        type="button"
        className="self-start rounded-md border border-input px-3 py-1 text-sm hover:bg-accent disabled:opacity-50"
        disabled={!anyChanged}
        onClick={() => void save("language", { language: null, projectVisible: null, highlightCurrentProject: null, coloredProviderIcons: null, sectionVisible: null, recentVisible: null, moreStep: null, ...Object.fromEntries(SECTION_IDS.map((id) => [collapsedKey(id), null])) }, () => setDrafts({}))}
      >
        {t.settingsResetAll}
      </button>
    </div>
  );
}

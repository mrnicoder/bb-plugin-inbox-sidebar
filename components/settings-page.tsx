import { useState } from "react";
import { experimental_ProviderIcon as ProviderIcon, experimental_useProviders, experimental_useRpcMutation, useSettings } from "@get-bb/plugin-sdk/app";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useLimits } from "../hooks/useLimits.ts";
import { useT } from "../hooks/useT.ts";
import { limitSchema, rpcContract } from "../lib/contract.ts";
import { LANGUAGE_SETTINGS } from "../lib/i18n.ts";
import { LIMIT_DEFAULTS, LIMIT_RANGES, SECTION_COLLAPSED_DEFAULTS, SECTION_IDS, SECTION_TITLE_KEYS, collapsedKey } from "../lib/model.ts";
import type { CollapsedKey, LimitKey, SectionId } from "../lib/model.ts";
import type { ProviderIconEntry } from "../lib/provider-icons.ts";
import { PROVIDER_ICON_ENTRIES, PROVIDER_ICON_KEYS, isApiProvider, resolveProviderIconKey } from "../lib/provider-icons.ts";
import { ColoredProviderIcon } from "./provider-icon.tsx";

const LIMIT_KEYS = ["projectVisible", "sectionVisible", "recentVisible", "moreStep"] as const satisfies readonly LimitKey[];

type FlagKey = CollapsedKey | "highlightCurrentProject" | "highlightCurrentThread" | "coloredProviderIcons";

const resetButton = "shrink-0 text-xs text-muted-foreground hover:text-foreground disabled:hidden";
const hintText = "text-xs text-muted-foreground";

function Group({ title, className, children }: { title: string; className?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className={cn("flex min-w-0 flex-col gap-3 rounded-md border border-input p-3", className)}>
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** One setting on one line: the label, «Reset» when there is something to reset, a short control. The hint goes under it. */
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
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 text-sm">{label}</span>
        <button type="button" className={resetButton} disabled={!canReset} onClick={onReset}>
          {resetLabel}
        </button>
        {children}
      </div>
      <span className={hintText}>{hint}</span>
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
  const anyChanged = SECTION_IDS.some(sectionChanged) || LIMIT_KEYS.some((key) => limits[key] !== LIMIT_DEFAULTS[key]) || !limits.highlightCurrentProject || !limits.highlightCurrentThread || !limits.coloredProviderIcons || language !== "auto";
  const matchedProviders = providers.flatMap((provider) => {
    const key = resolveProviderIconKey(provider);
    if (key === null) return [];
    const entry: ProviderIconEntry = PROVIDER_ICON_ENTRIES[key];
    return [{
      provider,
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
          className="w-16 shrink-0 text-right"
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

  const flagRow = (key: FlagKey, title: string, checked: boolean, changed: boolean, hint?: string) => (
    <div key={key} className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <label className="flex min-w-0 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 shrink-0 accent-current"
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
      {hint === undefined ? null : <span className={hintText}>{hint}</span>}
      {errors[key] === undefined ? null : (
        <span role="alert" className="text-xs text-destructive">
          {errors[key]}
        </span>
      )}
    </div>
  );

  // bb puts a nav panel into an `overflow-hidden` box of the window's height, so the page scrolls by itself.
  return (
    <div className="h-full overflow-y-auto">
      <div className="@container mx-auto w-full max-w-4xl p-4">
        <div className="grid items-start gap-3 @2xl:grid-cols-2">
          <Group title={t.settingsAppearanceGroup}>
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
                className="h-9 shrink-0 rounded-md border border-input bg-transparent px-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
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
            {flagRow("highlightCurrentProject", t.settingsHighlightProject, limits.highlightCurrentProject, !limits.highlightCurrentProject, t.settingsHighlightProjectHint)}
            {flagRow("highlightCurrentThread", t.settingsHighlightThread, limits.highlightCurrentThread, !limits.highlightCurrentThread, t.settingsHighlightThreadHint)}
          </Group>
          <Group title={t.settingsListsGroup}>{LIMIT_KEYS.map(limitField)}</Group>
          <Group title={t.settingsSectionsGroup}>
            <span className="text-sm">{t.settingsCollapsedByDefault}</span>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2">
              {SECTION_IDS.map((id) => flagRow(collapsedKey(id), t[SECTION_TITLE_KEYS[id]], limits.collapsed[id], sectionChanged(id)))}
            </div>
            <span className={hintText}>{t.settingsCollapsedByDefaultHint}</span>
          </Group>
          <Group title={t.settingsProviderIconsGroup}>
            {flagRow("coloredProviderIcons", t.settingsProviderIcons, limits.coloredProviderIcons, !limits.coloredProviderIcons, t.settingsProviderIconsHint)}
            <span className="text-sm">{t.settingsProviderIconsChanged}</span>
            {matchedProviders.length === 0 ? (
              <span className={hintText}>{t.settingsProviderIconsNone}</span>
            ) : (
              <div className="flex flex-col gap-1.5">
                {matchedProviders.map(({ provider, isApi, isAdaptive }) => (
                  <div key={provider.id} className="flex items-center gap-2 text-sm">
                    <span data-bbs-raw-provider-icon="" className="inline-flex shrink-0" title="bb">
                      <ProviderIcon providerKind="agent" provider={provider} className="size-5" aria-label={provider.displayName} />
                    </span>
                    <span aria-hidden="true" className="text-muted-foreground">→</span>
                    <ColoredProviderIcon provider={provider} className="size-5" />
                    <span className="min-w-0 flex-1 truncate">{provider.displayName}</span>
                    {isApi || isAdaptive ? (
                      <span className={cn("shrink-0", hintText)}>{isApi ? t.settingsProviderIconsApiTag : t.settingsProviderIconsAdaptiveTag}</span>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Group>
          <Group title={t.settingsProviderIconsCatalog(PROVIDER_ICON_KEYS.length)} className="@2xl:col-span-2">
            <div className="grid grid-cols-2 gap-x-3 gap-y-2 @2xl:grid-cols-5">
              {PROVIDER_ICON_KEYS.map((key) => (
                <div key={key} className="flex min-w-0 items-center gap-2 text-xs" title={key}>
                  <ColoredProviderIcon provider={{ id: key, displayName: key }} className="size-5" />
                  <span className="min-w-0 truncate">{key}</span>
                </div>
              ))}
            </div>
          </Group>
        </div>
        <button
          type="button"
          className="mt-3 rounded-md border border-input px-3 py-1 text-sm hover:bg-accent disabled:opacity-50"
          disabled={!anyChanged}
          onClick={() => void save("language", { language: null, projectVisible: null, highlightCurrentProject: null, highlightCurrentThread: null, coloredProviderIcons: null, sectionVisible: null, recentVisible: null, moreStep: null, ...Object.fromEntries(SECTION_IDS.map((id) => [collapsedKey(id), null])) }, () => setDrafts({}))}
        >
          {t.settingsResetAll}
        </button>
      </div>
    </div>
  );
}

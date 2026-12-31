import { Fragment, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Minus, Plus } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { experimental_ProviderIcon as ProviderIcon, experimental_useProviders, experimental_useRpcMutation, useSettings } from "@get-bb/plugin-sdk/app";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useLimits } from "../hooks/useLimits.ts";
import { usePrefs } from "../hooks/usePrefs.ts";
import { useT } from "../hooks/useT.ts";
import { limitSchema, rpcContract } from "../lib/contract.ts";
import { LANGUAGE_SETTINGS } from "../lib/i18n.ts";
import {
  DEFAULT_PREFS, LIMIT_DEFAULTS, LIMIT_RANGES, SECTION_COLLAPSED_DEFAULTS, SECTION_IDS, SECTION_TITLE_KEYS,
  collapsedKey, moveSection, orderedSections, setProviderIcon, toggleSection,
} from "../lib/model.ts";
import type { CollapsedKey, LimitKey } from "../lib/model.ts";
import { PROVIDER_ICON_VARIANTS } from "../lib/provider-icons.ts";
import { HighlightPreview } from "./highlight-preview.tsx";
import { IconCatalog } from "./icon-catalog.tsx";
import { ColoredProviderIcon } from "./provider-icon.tsx";

const LIMIT_KEYS = ["projectVisible", "waitingVisible", "workingVisible", "sectionVisible", "recentVisible", "moreStep"] as const satisfies readonly LimitKey[];
const LEVEL_KEYS = ["highlightProjectLevel", "highlightThreadLevel"] as const satisfies readonly LimitKey[];

type FlagKey = CollapsedKey | "highlightCurrentProject" | "highlightCurrentThread" | "highlightStripe" | "coloredProviderIcons" | "childThreadsUnread";

type SettingKey = LimitKey | "language" | FlagKey;

const selectClass = "h-9 shrink-0 rounded-md border border-input bg-transparent px-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring max-md:pointer-coarse:h-11";
/** A finger needs 44 px. */
const fingerSize = "size-9 shrink-0 max-md:pointer-coarse:size-11";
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

/** One setting on one line: the label, «Reset» when there is something to reset, a short control. A wide control goes under that line, the hint last. */
function Field({ label, hint, children, wide, onReset, canReset, resetLabel, error }: {
  label: string;
  hint: string;
  children?: React.ReactNode;
  wide?: React.ReactNode;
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
      {wide}
      <span className={hintText}>{hint}</span>
      {error === null ? null : (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}

function StepButton({ label, icon: Icon, disabled, onClick }: { label: string; icon: LucideIcon; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn("flex items-center justify-center rounded-md border border-input hover:bg-accent disabled:opacity-40", fingerSize)}
    >
      <Icon className="size-4" aria-hidden="true" />
    </button>
  );
}

/** `onSlide` runs on every move, `onRelease` once at the end of a drag and on every arrow key. */
function Slider({ label, value, min, max, onSlide, onRelease }: {
  label: string;
  value: number;
  min: number;
  max: number;
  onSlide: (value: number) => void;
  onRelease: (value: number) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  // React's `onChange` is the browser's `input` event; the native `change` is the one that waits for the release.
  useEffect(() => {
    const input = ref.current!;
    const release = () => onRelease(Number(input.value));
    input.addEventListener("change", release);
    return () => input.removeEventListener("change", release);
  });
  return (
    <input
      ref={ref}
      type="range"
      min={min}
      max={max}
      step={1}
      aria-label={label}
      aria-valuetext={`${value}%`}
      value={value}
      onChange={(event) => onSlide(Number(event.target.value))}
      className="bbs-range h-9 min-w-0 flex-1 max-md:pointer-coarse:h-11"
      style={{ "--bbs-fill": (value - min) / (max - min) } as CSSProperties}
    />
  );
}

/** Plugin settings page (bb navigation rail). Writes go through the `settings_set` RPC; `useSettings()` brings the result back. */
export function SettingsPage() {
  const t = useT();
  const limits = useLimits();
  const { values } = useSettings();
  const { prefs: stored, error: prefsError, update } = usePrefs();
  // Until the first load: the defaults; `update` does nothing then.
  const prefs = stored ?? DEFAULT_PREFS;
  const { providers } = experimental_useProviders();
  const mutation = experimental_useRpcMutation({ contract: rpcContract, method: "settings_set" });
  // Text being typed per field; absent = show the stored value.
  const [drafts, setDrafts] = useState<Partial<Record<LimitKey, string>>>({});
  const [errors, setErrors] = useState<Partial<Record<SettingKey, string>>>({});
  /** The provider whose icon is being picked. */
  const [picking, setPicking] = useState<string | null>(null);

  const save = async (key: SettingKey, patch: Parameters<typeof mutation.mutate>[0], done?: () => void) => {
    try {
      await mutation.mutate(patch);
      setErrors((e) => ({ ...e, [key]: undefined }));
      done?.();
    } catch (cause) {
      setErrors((e) => ({ ...e, [key]: t.settingsSaveFailed(cause instanceof Error ? cause.message : String(cause)) }));
    }
  };
  const clearDraft = (key: LimitKey) => setDrafts(({ [key]: _gone, ...rest }) => rest);

  // The stored value reaches the page after the answer of `settings_set`: a draft stays on screen until then.
  useEffect(() => {
    setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([key, text]) => text !== String(limits[key as LimitKey]))));
  }, [values]);

  const parseDraft = (key: LimitKey, text: string) => limitSchema(key).safeParse(text.trim() === "" ? Number.NaN : Number(text));
  const commit = (key: LimitKey) => {
    const text = drafts[key];
    if (text === undefined) return;
    const { min, max } = LIMIT_RANGES[key];
    const parsed = parseDraft(key, text);
    if (!parsed.success) {
      setErrors((e) => ({ ...e, [key]: t.settingsInvalid(min, max) }));
      return;
    }
    if (parsed.data === limits[key]) {
      setErrors((e) => ({ ...e, [key]: undefined }));
      clearDraft(key);
      return;
    }
    setDrafts((d) => ({ ...d, [key]: String(parsed.data) }));
    void save(key, { [key]: parsed.data });
  };
  /** The number on screen; the stored one while the text is not a valid number. */
  const shownNumber = (key: LimitKey): number => {
    const parsed = parseDraft(key, drafts[key] ?? "");
    return parsed.success ? parsed.data : limits[key];
  };
  const draftNumber = (key: LimitKey, value: number) => setDrafts((d) => ({ ...d, [key]: String(value) }));
  const saveNumber = (key: LimitKey, value: number) => {
    draftNumber(key, value);
    void save(key, { [key]: value });
  };
  const step = (key: LimitKey, by: -1 | 1) => saveNumber(key, shownNumber(key) + by);

  const labels: Record<LimitKey, { label: string; hint: string }> = {
    projectVisible: { label: t.settingsProjectVisible, hint: t.settingsProjectVisibleHint },
    waitingVisible: { label: t.settingsWaitingVisible, hint: t.settingsWaitingVisibleHint },
    workingVisible: { label: t.settingsWorkingVisible, hint: t.settingsWorkingVisibleHint },
    sectionVisible: { label: t.settingsSectionVisible, hint: t.settingsSectionVisibleHint },
    recentVisible: { label: t.settingsRecentVisible, hint: t.settingsRecentVisibleHint },
    moreStep: { label: t.settingsMoreStep, hint: t.settingsMoreStepHint },
    highlightProjectLevel: { label: t.settingsProjectLevel, hint: t.settingsProjectLevelHint },
    highlightThreadLevel: { label: t.settingsThreadLevel, hint: t.settingsThreadLevelHint },
  };
  const language = typeof values?.language === "string" ? values.language : "auto";
  const sections = orderedSections(prefs);
  const collapsedReset = Object.fromEntries(SECTION_IDS.map((id) => [collapsedKey(id), null]));
  const sectionsChanged =
    prefs.hiddenSections.length > 0 || SECTION_IDS.some((id, index) => sections[index] !== id || limits.collapsed[id] !== SECTION_COLLAPSED_DEFAULTS[id]);
  const resetSections = () => update((p) => ({ ...p, sectionOrder: [], hiddenSections: [] }));
  const anyChanged = sectionsChanged || Object.keys(prefs.providerIcons).length > 0 || [...LIMIT_KEYS, ...LEVEL_KEYS].some((key) => limits[key] !== LIMIT_DEFAULTS[key]) || !limits.highlightCurrentProject || !limits.highlightCurrentThread || !limits.highlightStripe || !limits.coloredProviderIcons || !limits.childThreadsUnread || language !== "auto";
  const prefsAlert = prefsError === null ? null : (
    <span role="alert" className="text-xs text-destructive">
      {prefsError}
    </span>
  );

  const limitField = (key: LimitKey) => {
    const { min, max } = LIMIT_RANGES[key];
    return (
      <Field
        key={key}
        label={labels[key].label}
        hint={`${labels[key].hint} (${t.settingsRange(min, max, LIMIT_DEFAULTS[key])})`}
        canReset={limits[key] !== LIMIT_DEFAULTS[key] || drafts[key] !== undefined}
        resetLabel={t.settingsReset}
        onReset={() => void save(key, { [key]: null }, () => clearDraft(key))}
        error={errors[key] ?? null}
      >
        <StepButton label={t.settingsDecrease(labels[key].label)} icon={Minus} disabled={shownNumber(key) <= min} onClick={() => step(key, -1)} />
        <Input
          className="w-14 shrink-0 px-1 text-center"
          type="text"
          inputMode="numeric"
          enterKeyHint="done"
          aria-label={labels[key].label}
          value={drafts[key] ?? String(limits[key])}
          onChange={(event) => setDrafts((d) => ({ ...d, [key]: event.target.value }))}
          onBlur={() => commit(key)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur(); // `onBlur` saves; the phone keyboard closes
          }}
        />
        <StepButton label={t.settingsIncrease(labels[key].label)} icon={Plus} disabled={shownNumber(key) >= max} onClick={() => step(key, 1)} />
      </Field>
    );
  };

  const flagRow = (key: FlagKey, title: string, checked: boolean, changed: boolean, hint?: string, disabled = false) => (
    <div key={key} className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <label className={cn("flex min-w-0 items-center gap-2 text-sm", disabled && "opacity-50")}>
          <input
            type="checkbox"
            className="size-4 shrink-0 accent-current"
            aria-label={title}
            checked={checked}
            disabled={disabled}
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

  const levelField = (key: (typeof LEVEL_KEYS)[number]) => {
    const { min, max } = LIMIT_RANGES[key];
    const { label, hint } = labels[key];
    const value = shownNumber(key);
    return (
      <Field
        key={key}
        label={`${label}: ${value}%`}
        hint={`${hint} (${t.settingsRange(min, max, LIMIT_DEFAULTS[key])})`}
        canReset={value !== LIMIT_DEFAULTS[key]}
        resetLabel={t.settingsReset}
        onReset={() => void save(key, { [key]: null }, () => clearDraft(key))}
        error={errors[key] ?? null}
        wide={
          <div className="flex items-center gap-3">
            <StepButton label={t.settingsDecrease(label)} icon={Minus} disabled={value <= min} onClick={() => step(key, -1)} />
            <Slider label={label} value={value} min={min} max={max} onSlide={(next) => draftNumber(key, next)} onRelease={(next) => saveNumber(key, next)} />
            <StepButton label={t.settingsIncrease(label)} icon={Plus} disabled={value >= max} onClick={() => step(key, 1)} />
          </div>
        }
      />
    );
  };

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
                className={selectClass}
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
            {flagRow("highlightStripe", t.settingsHighlightStripe, limits.highlightStripe, !limits.highlightStripe, t.settingsHighlightStripeHint, !limits.highlightCurrentThread)}
            {LEVEL_KEYS.map(levelField)}
            <HighlightPreview projectLevel={shownNumber("highlightProjectLevel")} threadLevel={shownNumber("highlightThreadLevel")} />
          </Group>
          <Group title={t.settingsListsGroup}>
            {LIMIT_KEYS.map(limitField)}
            {flagRow("childThreadsUnread", t.settingsChildUnread, limits.childThreadsUnread, !limits.childThreadsUnread, t.settingsChildUnreadHint)}
          </Group>
          <Group title={t.settingsSectionsGroup}>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-x-2 gap-y-1">
              <button
                type="button"
                className={cn(resetButton, "justify-self-start")}
                disabled={!sectionsChanged}
                onClick={() => {
                  resetSections();
                  void save(collapsedKey("waiting"), collapsedReset);
                }}
              >
                {t.settingsReset}
              </button>
              <span className={cn("col-start-2", hintText)}>{t.settingsSectionShow}</span>
              <span className={hintText}>{t.settingsSectionCollapsed}</span>
              <span className={cn("text-center", hintText)}>{t.settingsSectionOrder}</span>
              {sections.map((id, index) => {
                const title = t[SECTION_TITLE_KEYS[id]];
                const box = (label: string, checked: boolean, onChange: (checked: boolean) => void) => (
                  <label className={cn("flex items-center justify-center justify-self-center", fingerSize)}>
                    <input type="checkbox" className="size-4 accent-current" aria-label={label} checked={checked} onChange={(event) => onChange(event.target.checked)} />
                  </label>
                );
                return (
                  <Fragment key={id}>
                    <span className="col-start-1 text-sm">{title}</span>
                    {box(t.settingsSectionShowLabel(title), !prefs.hiddenSections.includes(id), () => update((p) => toggleSection(p, id)))}
                    {box(t.settingsSectionCollapsedLabel(title), limits.collapsed[id], (checked) => void save(collapsedKey(id), { [collapsedKey(id)]: checked }))}
                    <span className="flex gap-1">
                      <StepButton label={t.settingsSectionUp(title)} icon={ChevronUp} disabled={index === 0} onClick={() => update((p) => moveSection(p, id, -1))} />
                      <StepButton label={t.settingsSectionDown(title)} icon={ChevronDown} disabled={index === sections.length - 1} onClick={() => update((p) => moveSection(p, id, 1))} />
                    </span>
                    {errors[collapsedKey(id)] === undefined ? null : (
                      <span role="alert" className="col-span-4 text-xs text-destructive">
                        {errors[collapsedKey(id)]}
                      </span>
                    )}
                  </Fragment>
                );
              })}
            </div>
            <span className={hintText}>{t.settingsSectionsHint}</span>
            {prefsAlert}
          </Group>
          <Group title={t.settingsProviderIconsGroup}>
            {flagRow("coloredProviderIcons", t.settingsProviderIcons, limits.coloredProviderIcons, !limits.coloredProviderIcons, t.settingsProviderIconsHint)}
            <span className="text-sm">{t.settingsProviderIconsYours}</span>
            {providers.length === 0 ? (
              <span className={hintText}>{t.settingsProviderIconsNone}</span>
            ) : (
              <div className="flex flex-col gap-1.5">
                {[...providers].sort((a, b) => a.displayName.localeCompare(b.displayName)).map((provider) => {
                  const picked = prefs.providerIcons[provider.id];
                  const open = picking === provider.id;
                  return (
                  <Fragment key={provider.id}>
                  <div className="flex items-center gap-2 text-sm">
                    <span data-bbs-raw-provider-icon="" className="inline-flex shrink-0" title="bb">
                      <ProviderIcon providerKind="agent" provider={provider} className="size-5" aria-label={provider.displayName} />
                    </span>
                    <span aria-hidden="true" className="text-muted-foreground">→</span>
                    <ColoredProviderIcon provider={provider} picked={picked} className="size-5" />
                    <span className="min-w-0 flex-1 break-words">{provider.displayName}</span>
                    <button
                      type="button"
                      aria-label={t.settingsProviderIconsPickFor(provider.displayName)}
                      aria-expanded={open}
                      onClick={() => setPicking(open ? null : provider.id)}
                      className="h-8 shrink-0 rounded-md border border-input px-2 text-xs hover:bg-accent max-md:pointer-coarse:h-11"
                    >
                      {t.settingsProviderIconsPick}
                    </button>
                  </div>
                  {open ? (
                    <div className="rounded-md border border-input p-2">
                      <IconCatalog
                        picked={picked}
                        className="max-h-72 overflow-y-auto"
                        onPick={(id) => {
                          update((p) => setProviderIcon(p, provider.id, id));
                          setPicking(null);
                        }}
                      />
                    </div>
                  ) : null}
                  </Fragment>
                  );
                })}
              </div>
            )}
            {prefsAlert}
          </Group>
          <Group title={t.settingsProviderIconsCatalog(PROVIDER_ICON_VARIANTS.size)} className="@2xl:col-span-2">
            <IconCatalog className="@2xl:columns-5" />
          </Group>
        </div>
        <button
          type="button"
          className="mt-3 rounded-md border border-input px-3 py-1 text-sm hover:bg-accent disabled:opacity-50"
          disabled={!anyChanged}
          onClick={() => {
            resetSections();
            update((p) => ({ ...p, providerIcons: {} }));
            void save("language", { language: null, projectVisible: null, highlightCurrentProject: null, highlightCurrentThread: null, highlightStripe: null, highlightProjectLevel: null, highlightThreadLevel: null, coloredProviderIcons: null, childThreadsUnread: null, waitingVisible: null, workingVisible: null, sectionVisible: null, recentVisible: null, moreStep: null, ...collapsedReset }, () => setDrafts({}));
          }}
        >
          {t.settingsResetAll}
        </button>
      </div>
    </div>
  );
}

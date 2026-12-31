// Shared by the server and the app bundle: must not import node modules.
import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { LANGUAGE_SETTINGS } from "./i18n.ts";
import { DEFAULT_PREFS, HIGHLIGHT_STRENGTHS, LIMIT_RANGES, SECTION_IDS, collapsedKey } from "./model.ts";
import type { CollapsedKey, LimitKey } from "./model.ts";
import type { SidebarPrefs } from "./model.ts";

const postponedEntry = z.object({ at: z.number(), until: z.number().nullable() });
/** A record saved before snooze held a bare number (the time of «Позже»): it becomes `{ at, until: null }`. */
const postponedStored = z.union([z.number().transform((at) => ({ at, until: null as number | null })), postponedEntry]);
const projectStyle = z.object({ icon: z.string().optional(), color: z.string().optional() });
const idList = z.array(z.string());

export const prefsSchema = z.object({
  postponed: z.record(z.string(), postponedStored),
  closed: z.record(z.string(), z.number()),
  pinned: idList,
  hiddenProjects: idList,
  expanded: idList,
  projectStyle: z.record(z.string(), projectStyle),
  projectOrder: idList,
  threadOrder: z.record(z.string(), idList),
  sectionOrder: idList,
  hiddenSections: idList,
  providerIcons: z.record(z.string(), z.string()),
});

/** One change to the stored prefs; see `PrefsOp` in model.ts. A dictionary op without `value` deletes the key. */
export const prefsOpSchema = z.union([
  z.object({ field: z.literal("postponed"), key: z.string(), value: postponedEntry.optional() }),
  z.object({ field: z.literal("closed"), key: z.string(), value: z.number().optional() }),
  z.object({ field: z.literal("projectStyle"), key: z.string(), value: projectStyle.optional() }),
  z.object({ field: z.literal("threadOrder"), key: z.string(), value: idList.optional() }),
  z.object({ field: z.literal("providerIcons"), key: z.string(), value: z.string().optional() }),
  z.object({ field: z.enum(["pinned", "hiddenProjects", "expanded", "projectOrder", "sectionOrder", "hiddenSections"]), value: idList }),
]);

/** One limit: a whole number inside its range. Also validates the setting itself in bb (see server.ts). */
export const limitSchema = (key: LimitKey) => {
  const { min, max } = LIMIT_RANGES[key];
  return z.number().int().min(min).max(max);
};

/** `settings_set` input: a value changes a setting, `null` resets it to the default, a missing key stays as it is. */
export const settingsPatchSchema = z.object({
  language: z.enum(LANGUAGE_SETTINGS as [string, ...string[]]).nullable().optional(),
  projectVisible: limitSchema("projectVisible").nullable().optional(),
  highlightCurrentProject: z.boolean().nullable().optional(),
  highlightCurrentThread: z.boolean().nullable().optional(),
  highlightStripe: z.boolean().nullable().optional(),
  highlightStrength: z.enum(HIGHLIGHT_STRENGTHS).nullable().optional(),
  threadHighlightStrength: z.enum(HIGHLIGHT_STRENGTHS).nullable().optional(),
  coloredProviderIcons: z.boolean().nullable().optional(),
  childThreadsUnread: z.boolean().nullable().optional(),
  waitingVisible: limitSchema("waitingVisible").nullable().optional(),
  workingVisible: limitSchema("workingVisible").nullable().optional(),
  sectionVisible: limitSchema("sectionVisible").nullable().optional(),
  moreStep: limitSchema("moreStep").nullable().optional(),
  recentVisible: limitSchema("recentVisible").nullable().optional(),
  ...Object.fromEntries(SECTION_IDS.map((id) => [collapsedKey(id), z.boolean().nullable().optional()])) as Record<CollapsedKey, z.ZodOptional<z.ZodNullable<z.ZodBoolean>>>,
});

const idName = z.object({ id: z.string(), name: z.string() });
export const peerSnapshotSchema = z.object({
  url: z.string(), hostId: z.string(), name: z.string(), selfId: z.string().nullable(), aliasId: z.string().nullable(),
  online: z.boolean(), lastOkAt: z.number().nullable(),
  threads: z.array(z.object({
    id: z.string(), projectId: z.string(), parentThreadId: z.string().nullable(), title: z.string(), status: z.string(), queuedWork: z.string(),
    hasPendingInteraction: z.boolean(), isUnread: z.boolean(), background: z.number(), hostId: z.string().nullable(),
    createdAt: z.number(), updatedAt: z.number(), latestAttentionAt: z.number(),
  })),
  projects: z.array(idName),
  prefs: prefsSchema,
});
/** What to show after a switch between laptops. */
export const openTargetSchema = z.object({ threadId: z.string().optional(), projectId: z.string().optional(), scope: z.string().optional() });

export const rpcContract = defineRpcContract({
  /** The second laptop's threads, projects and marks; null when none is set up. See peer-server.ts. */
  peer_get: { input: z.null(), output: peerSnapshotSchema.nullable(), tags: () => ["peer"] },
  peer_refresh: { input: z.null(), output: z.null() },
  peer_prefs_patch: { input: z.array(prefsOpSchema), output: z.null() },
  peer_act: { input: z.object({ action: z.enum(["archive", "unarchive", "read", "unread"]), threadId: z.string() }), output: z.null() },
  peer_open: { input: openTargetSchema, output: z.null() },
  pending_take: { input: z.null(), output: openTargetSchema.nullable() },
  prefs_get: { input: z.null(), output: prefsSchema, tags: () => ["prefs"] },
  prefs_patch: { input: z.array(prefsOpSchema), output: prefsSchema },
  /** The app cannot write plugin settings itself; the server does it. The new values reach the app through `useSettings()`. */
  settings_set: { input: settingsPatchSchema, output: z.null() },
  /** threadId -> unreported background tasks and shell-task servers; see lib/background.ts. */
  /** Stops the thread's server tasks without a message to the thread; answers after their processes have exited: `exited` false means some still run after the wait. */
  server_stop: { input: z.object({ threadId: z.string() }), output: z.object({ stopped: z.number(), exited: z.boolean() }) },
  background_get: { input: z.null(), output: z.record(z.string(), z.object({ tasks: z.number(), servers: z.number() })), tags: () => ["background"] },
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A dictionary field: a broken entry is dropped by key, a field that is not an object resets to empty. */
function healRecord<T>(raw: unknown, field: string, value: z.ZodType<T>, warn: (message: string) => void): Record<string, T> {
  if (raw === undefined) return {};
  if (!isRecord(raw)) {
    warn(`inbox-sidebar prefs.${field}: not an object, reset to empty`);
    return {};
  }
  const kept: [string, T][] = [];
  for (const [key, entry] of Object.entries(raw)) {
    const parsed = value.safeParse(entry);
    if (parsed.success) kept.push([key, parsed.data]);
  }
  const dropped = Object.keys(raw).length - kept.length;
  if (dropped > 0) warn(`inbox-sidebar prefs.${field}: dropped ${dropped} broken entries`);
  return Object.fromEntries(kept);
}

function healList(raw: unknown, field: string, warn: (message: string) => void): string[] {
  if (raw === undefined) return [];
  const parsed = idList.safeParse(raw);
  if (parsed.success) return parsed.data;
  warn(`inbox-sidebar prefs.${field}: not a list of strings, reset to empty`);
  return [];
}

/**
 * Reads a stored record field by field, so one broken field or entry costs only itself.
 * Missing fields take their defaults; `warn` hears about everything that was dropped.
 */
export function parsePrefs(stored: unknown, warn: (message: string) => void): SidebarPrefs {
  if (!isRecord(stored)) {
    if (stored !== null && stored !== undefined) warn("inbox-sidebar prefs: stored value is not an object, using defaults");
    return DEFAULT_PREFS;
  }
  return {
    postponed: healRecord(stored.postponed, "postponed", postponedStored, warn),
    closed: healRecord(stored.closed, "closed", z.number(), warn),
    pinned: healList(stored.pinned, "pinned", warn),
    hiddenProjects: healList(stored.hiddenProjects, "hiddenProjects", warn),
    expanded: healList(stored.expanded, "expanded", warn),
    projectStyle: healRecord(stored.projectStyle, "projectStyle", projectStyle, warn),
    projectOrder: healList(stored.projectOrder, "projectOrder", warn),
    threadOrder: healRecord(stored.threadOrder, "threadOrder", idList, warn),
    sectionOrder: healList(stored.sectionOrder, "sectionOrder", warn),
    hiddenSections: healList(stored.hiddenSections, "hiddenSections", warn),
    providerIcons: healRecord(stored.providerIcons, "providerIcons", z.string(), warn),
  };
}

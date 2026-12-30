// Server side of the ACP background stopgap (see lib/background.ts).
// A background task starts inside a turn and its end wakes the thread with a new turn, so the count
// only changes at turn edges: read the transcript when an ACP thread goes idle, clear it when it turns active.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { access, readFile, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { MAX_TASK_AGE_MS, runningTaskStarts } from "./lib/background.ts";
import type { BackgroundCounts } from "./lib/background.ts";
import { finishStop, shellTaskCounts, stopServers } from "./shell-tasks-server.ts";

const ACP_PROVIDER_PREFIX = "acp-";
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** KV flag: bb's ACP provider was seen reporting background tasks itself; the stopgap is off for good. */
const NATIVE_KEY = "acpBackgroundNative";

interface ThreadRef {
  id: string;
  providerId?: string;
}

/** `projectsDir`: the agent's transcript folder; `shellTasksDb`: shell-tasks database; `stopWaitMs`: time a server gets after SIGTERM. Tests pass their own. */
export function trackBackground(
  bb: BbPluginApi,
  projectsDir = join(homedir(), ".claude", "projects"),
  shellTasksDb = join(homedir(), ".bb", "plugins", "shell-tasks", "data.db"),
  listenerGroups?: ReadonlySet<number>,
  hostId?: string,
  stopWaitMs?: number,
): { counts: () => Promise<BackgroundCounts>; stop: (threadId: string) => Promise<{ stopped: number; exited: boolean }> } {
  const counts = new Map<string, number>();
  const expiry = new Map<string, ReturnType<typeof setTimeout>>();
  let native: boolean | undefined;
  const retired = () => native === true;
  let lsofWarned = false;
  function warnLsofMissing(): void {
    if (lsofWarned) return;
    lsofWarned = true;
    bb.log.warn("inbox-sidebar: lsof is not installed; shell-tasks servers are not detected and count as plain tasks");
  }
  /** Bumped by every clear: a recount that awaited across a newer event drops its result. */
  const generation = new Map<string, number>();

  function set(threadId: string, count: number): void {
    if ((counts.get(threadId) ?? 0) === count) return;
    if (count === 0) counts.delete(threadId);
    else counts.set(threadId, count);
    bb.rpc.experimental_invalidate(["background"]);
  }

  function clear(threadId: string): void {
    generation.set(threadId, (generation.get(threadId) ?? 0) + 1);
    clearTimeout(expiry.get(threadId));
    expiry.delete(threadId);
    set(threadId, 0);
  }

  async function transcriptPath(threadId: string): Promise<string | null> {
    const [identity] = await bb.sdk.threads.events.list({ threadId, types: ["thread/identity"], order: "desc", limit: "1" });
    const sessionId = (identity as { data?: { providerThreadId?: unknown } } | undefined)?.data?.providerThreadId;
    // The agent names transcripts by session UUID; anything else must not reach a path.
    if (typeof sessionId !== "string" || !SESSION_ID.test(sessionId)) return null;
    for (const dir of await readdir(projectsDir)) {
      const path = join(projectsDir, dir, `${sessionId}.jsonl`);
      try {
        await access(path);
        return path;
      } catch {
        // not in this project folder
      }
    }
    return null;
  }

  /** bb itself counts background work of this thread: its ACP provider now emits backgroundTask events. */
  async function bbReportsBackground(threadId: string): Promise<boolean> {
    const [row] = await bb.sdk.threads.list({ threadIds: [threadId], limit: 1 });
    const a = row?.activity;
    return a !== undefined && a.activeBackgroundCommandCount + a.activeBackgroundAgentCount > 0;
  }

  /** Turns the stopgap off for good (no double count) and tells the user once to remove it. */
  async function retire(threadId: string): Promise<void> {
    if (native === true) return; // another thread retired it while this one awaited
    native = true;
    for (const id of [...counts.keys()]) clear(id);
    await bb.storage.kv.set(NATIVE_KEY, true);
    bb.log.warn("inbox-sidebar: bb now reports ACP background tasks itself; the transcript stopgap is off");
    await bb.sdk.plugins.callRpc({
      pluginId: "push-notifications",
      method: "notifications.send",
      input: {
        title: "Inbox Sidebar: background tasks",
        body: "bb now counts background tasks of ACP threads itself, so the plugin has turned its own count off.",
        threadId,
      },
      outputSchema: z.object({ ok: z.literal(true), channels: z.array(z.string()) }),
    });
  }

  async function recount(thread: ThreadRef): Promise<void> {
    clear(thread.id);
    const mine = generation.get(thread.id);
    const stale = () => generation.get(thread.id) !== mine;
    native ??= (await bb.storage.kv.get<boolean>(NATIVE_KEY)) === true;
    if (native) return;
    if (thread.providerId?.startsWith(ACP_PROVIDER_PREFIX) !== true) return;
    const path = await transcriptPath(thread.id);
    if (path === null) return;
    const now = Date.now();
    const starts = runningTaskStarts(await readFile(path, "utf8"), now);
    if (starts.length > 0 && (await bbReportsBackground(thread.id))) {
      await retire(thread.id);
      return;
    }
    if (stale() || retired()) return; // another thread may have retired the stopgap meanwhile
    set(thread.id, starts.length);
    if (starts.length === 0) return;
    // A task killed without an end record (crashed session) stops counting at the agent's own limit.
    const timer = setTimeout(() => void recount(thread), Math.min(...starts) + MAX_TASK_AGE_MS - now + 1000);
    timer.unref?.();
    expiry.set(thread.id, timer);
  }

  const guarded = (thread: ThreadRef) =>
    recount(thread).catch((cause: unknown) => bb.log.warn(`inbox-sidebar background ${thread.id}: ${String(cause)}`));

  // Shell-tasks counts change at turn edges too, so the UI refetches on every idle and active event.
  bb.events.on("thread.idle", ({ thread }) => {
    bb.rpc.experimental_invalidate(["background"]);
    return guarded(thread);
  });
  bb.events.on("thread.active", ({ thread }) => {
    bb.rpc.experimental_invalidate(["background"]);
    clear(thread.id);
  });
  bb.events.on("thread.deleted", ({ thread }) => clear(thread.id));
  bb.onDispose(() => {
    for (const timer of expiry.values()) clearTimeout(timer);
  });

  // A restart forgets the counts: recount ACP threads that went idle recently enough to still run a task.
  void (async () => {
    const since = Date.now() - MAX_TASK_AGE_MS;
    for (const thread of await bb.sdk.threads.list({ limit: 200 })) {
      if (thread.status === "idle" && thread.updatedAt >= since) await guarded(thread);
    }
  })().catch((cause: unknown) => bb.log.warn(`inbox-sidebar background startup: ${String(cause)}`));

  // Not gated by the ACP `native` flag or the provider: shell-tasks tasks count for every thread.
  return {
    /**
     * Stops the thread's server tasks and answers when their processes are gone, those that ignore SIGTERM by SIGKILL
     * (`exited: false`: some still run). The supervisor records the stop in its database a moment later, so the UI
     * refetches after the wait.
     */
    stop: async (threadId) => {
      const groups = await stopServers(threadId, shellTasksDb, listenerGroups, undefined, hostId);
      const exited = await finishStop(groups, stopWaitMs);
      if (groups.size > 0) setTimeout(() => bb.rpc.experimental_invalidate(["background"]), 1000).unref?.();
      return { stopped: groups.size, exited };
    },
    counts: async () => {
      let shellCounts: BackgroundCounts;
      try {
        shellCounts = await shellTaskCounts(shellTasksDb, listenerGroups, hostId, warnLsofMissing);
      } catch (cause) {
        bb.log.warn(`inbox-sidebar background_get: ${String(cause)}`);
        throw cause;
      }
      const merged = new Map(Object.entries(shellCounts));
      for (const [threadId, n] of counts) {
        const shell = merged.get(threadId) ?? { tasks: 0, servers: 0 };
        merged.set(threadId, { tasks: shell.tasks + n, servers: shell.servers });
      }
      return Object.fromEntries(merged);
    },
  };
}

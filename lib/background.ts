// Stopgap for bb's ACP provider: it emits no backgroundTask events, so bb's activity
// counters stay 0 while such a thread runs a background command or agent. The server reads the
// agent's transcript (JSONL) instead. Pure: no node modules, shared with tests.
// Started: a tool result with `backgroundTaskId` (Bash in the background) or `status: "async_launched"` (Agent).
// Ended: the agent queuing the task's notification (a `queue-operation` enqueue whose content starts with
// `<task-notification>`; written both when the notification starts a turn and when a running turn absorbs it),
// or a TaskStop result naming `task_id`. A task-id quoted in any other line (a reply, a tool output) ends nothing.

/** The agent stops a background command after 2 h at most; an older task without an end record is dead. */
export const MAX_TASK_AGE_MS = 2 * 60 * 60 * 1000;

const NOTIFIED_ID = /<task-id>([A-Za-z0-9_-]+)<\/task-id>/;

/** Start times (epoch ms) of the tasks still running at `now`. */
export function runningTaskStarts(jsonl: string, now: number): number[] {
  const started = new Map<string, number>();
  const ended = new Set<string>();
  for (const line of jsonl.split("\n")) {
    if (line.length === 0) continue;
    if (!line.includes("toolUseResult") && !line.includes("queue-operation")) continue;
    let entry: { type?: unknown; operation?: unknown; content?: unknown; timestamp?: string; toolUseResult?: unknown };
    try {
      entry = JSON.parse(line);
    } catch {
      continue; // the last line can be half-written while the agent appends
    }
    if (entry.type === "queue-operation") {
      if (entry.operation !== "enqueue" || typeof entry.content !== "string" || !entry.content.startsWith("<task-notification>")) continue;
      const id = NOTIFIED_ID.exec(entry.content)?.[1];
      if (id !== undefined) ended.add(id);
      continue;
    }
    const result = entry.toolUseResult;
    if (result === null || typeof result !== "object") continue;
    const r = result as Record<string, unknown>;
    const at = Date.parse(entry.timestamp ?? "");
    if (typeof r.backgroundTaskId === "string") started.set(r.backgroundTaskId, at);
    if (r.status === "async_launched" && typeof r.agentId === "string") started.set(r.agentId, at);
    if (typeof r.task_id === "string" && typeof r.message === "string" && r.message.startsWith("Successfully stopped")) {
      ended.add(r.task_id);
    }
  }
  return [...started].filter(([id, at]) => !ended.has(id) && now - at < MAX_TASK_AGE_MS).map(([, at]) => at);
}

export type BackgroundCounts = Record<string, { tasks: number; servers: number }>;

/** The last result per source thread: a new object for an unchanged thread would render its row again. */
const counted = new WeakMap<object, { activity: { backgroundCommands: number }; servers?: number }>();

/** Adds tasks to `activity.backgroundCommands` and exposes servers separately; a thread without a count keeps its object. */
export function withBackground<T extends { id: string; activity: { backgroundCommands: number } }>(
  threads: readonly T[],
  counts: Readonly<BackgroundCounts>,
): (T & { servers?: number })[] {
  return threads.map((thread) => {
    const extra = counts[thread.id];
    if (extra === undefined || (extra.tasks === 0 && extra.servers === 0)) return thread;
    const backgroundCommands = thread.activity.backgroundCommands + extra.tasks;
    const last = counted.get(thread);
    if (last !== undefined && last.activity.backgroundCommands === backgroundCommands && last.servers === extra.servers) return last as T & { servers?: number };
    const next = { ...thread, activity: { ...thread.activity, backgroundCommands }, servers: extra.servers };
    counted.set(thread, next);
    return next;
  });
}

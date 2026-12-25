// Stopgap: bb core does not count shell-tasks plugin tasks in thread activity. The plugin has no RPC,
// so its SQLite state is read directly, read-only. Remove when bb counts these tasks itself.
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import type { BackgroundCounts } from "./lib/background.ts";

const exec = promisify(execFile);
// A hung lsof would stop every later count, because counts share one process.
const LSOF_TIMEOUT_MS = 10_000;
const PS_TIMEOUT_MS = 5_000;

const RUNNING_TASKS = `
  select thread_id, host_id, pid from tasks
  where status = 'running' and cleared_at is null`;

/** This machine's bb host id; shell-tasks keeps the tasks of every machine in one database. */
function readLocalHostId(): string {
  return readFileSync(join(homedir(), ".bb", "host-id"), "utf8").trim();
}

/** True when `pid` is a shell-tasks supervisor (its argv carries `--shell-task-supervisor`), not a reused pid. */
async function isSupervisor(pid: number): Promise<boolean> {
  try {
    return (await exec("ps", ["-o", "command=", "-p", String(pid)], { timeout: PS_TIMEOUT_MS })).stdout.includes("--shell-task-supervisor");
  } catch {
    return false; // ps exits 1 when the pid does not exist; a ps killed at the timeout proves nothing either
  }
}

/** Process groups containing a TCP listener. A shell-task's supervisor PID is its process group ID. */
async function readListenerGroups(): Promise<Set<number>> {
  let output: string;
  try {
    output = (await exec("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-F", "pg"], { timeout: LSOF_TIMEOUT_MS })).stdout;
  } catch (cause) {
    // lsof exits 1 with no output when nothing listens; any other failure is real.
    const failed = cause as { code?: number | string; stdout?: string };
    if (failed.code !== 1 || (failed.stdout ?? "") !== "") throw cause;
    return new Set();
  }
  return new Set(output.split("\n").filter((line) => line.startsWith("g")).map((line) => Number(line.slice(1))));
}

const lsofMissing = (cause: unknown): boolean => (cause as NodeJS.ErrnoException).code === "ENOENT";

let listing: Promise<Set<number>> | null = null;

/** For counts only: calls made while lsof runs share that one process. Nothing is kept once it ends. */
function sharedListenerGroups(): Promise<Set<number>> {
  listing ??= readListenerGroups().finally(() => {
    listing = null;
  });
  return listing;
}

/**
 * Running shell-tasks tasks and servers per thread id. A missing database holds no tasks.
 * Without lsof servers cannot be told apart: every task counts as a plain one and `onLsofMissing` is called.
 */
export async function shellTaskCounts(
  dbPath = join(homedir(), ".bb/plugins/shell-tasks/data.db"),
  listenerGroups?: ReadonlySet<number>,
  hostId?: string,
  onLsofMissing: () => void = () => {},
): Promise<BackgroundCounts> {
  if (!existsSync(dbPath)) return {};
  const db = new DatabaseSync(dbPath, { readOnly: true });
  let rows: { thread_id: string; host_id: string; pid: number | null }[];
  try {
    rows = db.prepare(RUNNING_TASKS).all() as typeof rows;
  } finally {
    db.close();
  }
  if (rows.length === 0) return {};
  let groups: ReadonlySet<number>;
  try {
    groups = listenerGroups ?? (await sharedListenerGroups());
  } catch (cause) {
    if (!lsofMissing(cause)) throw cause;
    onLsofMissing();
    groups = new Set();
  }
  const local = hostId ?? readLocalHostId();
  const counts = new Map<string, { tasks: number; servers: number }>();
  for (const row of rows) {
    const count = counts.get(row.thread_id) ?? { tasks: 0, servers: 0 };
    // A pid of another machine says nothing about a local process: those tasks stay plain tasks.
    if (row.host_id === local && row.pid !== null && groups.has(row.pid)) count.servers += 1;
    else count.tasks += 1;
    counts.set(row.thread_id, count);
  }
  return Object.fromEntries(counts);
}

/** True while any process of the group exists (signal 0 only probes). EPERM means it exists but is not ours. */
function groupAlive(pgid: number): boolean {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (cause) {
    return (cause as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Waits until every process group is gone; false when some still run after `timeoutMs`. `alive` is injected by tests. */
export async function waitGone(
  pgids: readonly number[],
  timeoutMs = 8000,
  alive: (pgid: number) => boolean = groupAlive,
  pollMs = 100,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (pgids.some(alive)) {
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  return true;
}

/**
 * SIGTERM to the process group of each running server task of `threadId`, as shell-tasks' own `stop` does;
 * the supervisor then records the task as stopped. Targets come only from the shell-tasks database rows of
 * that thread whose process group holds a TCP listener, so a reused or foreign pid is never signalled.
 * Only rows of this machine whose pid is a live shell-tasks supervisor are signalled. The lsof listing is always
 * a fresh one; without lsof nothing is signalled and the call rejects.
 * Returns the signalled process group ids. `signal`, `hostId` and `supervisor` are injected by tests.
 */
export async function stopServers(
  threadId: string,
  dbPath = join(homedir(), ".bb/plugins/shell-tasks/data.db"),
  listenerGroups?: ReadonlySet<number>,
  signal: (pgid: number) => void = (pgid) => process.kill(-pgid, "SIGTERM"),
  hostId?: string,
  supervisor: (pid: number) => boolean | Promise<boolean> = isSupervisor,
): Promise<number[]> {
  if (!existsSync(dbPath)) return [];
  const db = new DatabaseSync(dbPath, { readOnly: true });
  let pids: number[];
  try {
    const local = hostId ?? readLocalHostId();
    const rows = db.prepare(`${RUNNING_TASKS} and thread_id = ? and host_id = ?`).all(threadId, local) as { pid: number | null }[];
    pids = rows.flatMap((row) => (row.pid === null ? [] : [row.pid]));
  } finally {
    db.close();
  }
  if (pids.length === 0) return [];
  let groups: ReadonlySet<number>;
  try {
    groups = listenerGroups ?? (await readListenerGroups());
  } catch (cause) {
    if (!lsofMissing(cause)) throw cause;
    throw new Error("lsof is not installed on the bb server's machine: servers cannot be recognised, nothing was stopped", { cause });
  }
  const signalled: number[] = [];
  for (const pgid of pids) {
    // Checked right before its own signal, so that no other wait sits between the two.
    if (!groups.has(pgid) || !(await supervisor(pgid))) continue;
    try {
      signal(pgid);
      signalled.push(pgid);
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== "ESRCH") throw cause; // the group exited meanwhile: that is the goal
    }
  }
  return signalled;
}

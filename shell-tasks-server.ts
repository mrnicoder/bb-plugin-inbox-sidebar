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

interface Process {
  pid: number;
  pgid: number;
  uid: number;
  startedAt: number;
  command: string;
}

/** Every process of this machine. `ps` gives start times as whole seconds. */
async function listProcesses(): Promise<Process[]> {
  const env = { ...process.env, LC_ALL: "C", TZ: "UTC" };
  const { stdout } = await exec("ps", ["-axo", "pid=,pgid=,uid=,lstart=,comm="], { env, timeout: PS_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 });
  return [...stdout.matchAll(/^ *(\d+) +(\d+) +(\d+) +(\w+ +\w+ +\d+ +[\d:]+ +\d+) +(.+?) *$/gm)].map(([, pid, pgid, uid, start, command]) => ({
    pid: Number(pid),
    pgid: Number(pgid),
    uid: Number(uid),
    startedAt: Date.parse(`${start} UTC`),
    command: command!,
  }));
}

/** Waits until no process group is `alive`; false when some still are after `timeoutMs`. */
export async function waitGone(
  pgids: readonly number[],
  timeoutMs: number,
  alive: (pgid: number) => boolean | Promise<boolean>,
  pollMs = 100,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (const pgid of pgids) {
    while (await alive(pgid)) {
      if (Date.now() >= deadline) return false;
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  }
  return true;
}

/** A process of the task may look this much older than the task: `ps` cuts start times to whole seconds. */
const START_TOLERANCE_MS = 2000;

/**
 * Waits for the groups `stopServers` signalled (group id → start time of the task) to end, and sends SIGKILL to
 * what outlives SIGTERM. The group leader is the shell-tasks supervisor: it ignores SIGTERM, records the result
 * once the other members are gone and then exits, so it is neither waited for nor killed.
 * True when no member but the leader is left. The other arguments are injected by tests.
 */
export async function finishStop(
  groups: ReadonlyMap<number, number>,
  waitMs = 8000,
  list: () => Promise<Process[]> = listProcesses,
  kill: (pid: number) => void = (pid) => process.kill(pid, "SIGKILL"),
  killWaitMs = 2000,
  pollMs = 100,
): Promise<boolean> {
  // The supervisor polls its group with a `ps` of its own, which is a member too; it skips that one the same way.
  const members = async (pgid: number) => (await list()).filter((p) => p.pgid === pgid && p.pid !== pgid && p.command !== "ps");
  const alive = async (pgid: number) => (await members(pgid)).length > 0;
  // Each group on its own: once seen empty, its id is never used again.
  const ended = await Promise.all(
    [...groups].map(async ([pgid, startedAt]) => {
      if (await waitGone([pgid], waitMs, alive, pollMs)) return true;
      for (const { pid, uid, startedAt: born } of await members(pgid)) {
        if (pid <= 1 || pid === process.pid || uid !== process.getuid?.() || !(born >= startedAt - START_TOLERANCE_MS)) continue;
        try {
          kill(pid);
        } catch (cause) {
          if ((cause as NodeJS.ErrnoException).code !== "ESRCH") throw cause; // it exited meanwhile: that is the goal
        }
      }
      return waitGone([pgid], killWaitMs, alive, pollMs);
    }),
  );
  return ended.every(Boolean);
}

/**
 * SIGTERM to the process group of each running server task of `threadId`, as shell-tasks' own `stop` does;
 * the supervisor then records the task as stopped. Targets come only from the shell-tasks database rows of
 * that thread whose process group holds a TCP listener, so a reused or foreign pid is never signalled.
 * Only rows of this machine whose pid is a live shell-tasks supervisor are signalled. The lsof listing is always
 * a fresh one; without lsof nothing is signalled and the call rejects.
 * Returns the signalled process group ids with the start time of each task, for `finishStop`. `signal`, `hostId` and `supervisor` are injected by tests.
 */
export async function stopServers(
  threadId: string,
  dbPath = join(homedir(), ".bb/plugins/shell-tasks/data.db"),
  listenerGroups?: ReadonlySet<number>,
  signal: (pgid: number) => void = (pgid) => process.kill(-pgid, "SIGTERM"),
  hostId?: string,
  supervisor: (pid: number) => boolean | Promise<boolean> = isSupervisor,
): Promise<Map<number, number>> {
  const signalled = new Map<number, number>();
  if (!existsSync(dbPath)) return signalled;
  const db = new DatabaseSync(dbPath, { readOnly: true });
  let rows: { pid: number; started_at: number }[];
  try {
    const local = hostId ?? readLocalHostId();
    rows = db
      .prepare("select pid, started_at from tasks where status = 'running' and cleared_at is null and pid is not null and thread_id = ? and host_id = ?")
      .all(threadId, local) as typeof rows;
  } finally {
    db.close();
  }
  if (rows.length === 0) return signalled;
  let groups: ReadonlySet<number>;
  try {
    groups = listenerGroups ?? (await readListenerGroups());
  } catch (cause) {
    if (!lsofMissing(cause)) throw cause;
    throw new Error("lsof is not installed on the bb server's machine: servers cannot be recognised, nothing was stopped", { cause });
  }
  for (const { pid: pgid, started_at: startedAt } of rows) {
    // Checked right before its own signal, so that no other wait sits between the two.
    if (!groups.has(pgid) || !(await supervisor(pgid))) continue;
    try {
      signal(pgid);
      signalled.set(pgid, startedAt);
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== "ESRCH") throw cause; // the group exited meanwhile: that is the goal
    }
  }
  return signalled;
}

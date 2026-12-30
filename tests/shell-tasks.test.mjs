// Shell-tasks stopgap: counts running tasks per thread from the plugin's SQLite database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { finishStop, shellTaskCounts, stopServers as stopServersRaw, waitGone } from '../shell-tasks-server.ts';

/** The signalled process group ids; `stopServers` maps each one to its task's start time. */
const stopServers = async (...args) => [...(await stopServersRaw(...args)).keys()];

async function tasksDb(rows) {
  const path = join(await mkdtemp(join(tmpdir(), 'bbs-shell-')), 'data.db');
  const db = new DatabaseSync(path);
  db.exec('create table tasks (id text primary key, thread_id text, host_id text, status text, pid integer, cleared_at integer, started_at integer default 5000)');
  const insert = db.prepare('insert into tasks (id, thread_id, host_id, status, pid, cleared_at) values (?, ?, ?, ?, ?, ?)');
  rows.forEach(([thread, status, pid, clearedAt, host], i) => insert.run(`task-${i}`, thread, host ?? 'H', status, pid, clearedAt ?? null));
  db.close();
  return path;
}

test('shell-tasks: counts running, uncleared tasks and listening process groups separately per thread', async () => {
  const path = await tasksDb([
    ['A', 'running', 101],
    ['A', 'running', 102],
    ['A', 'running', 103],
    ['B', 'success', 104],
    ['C', 'running', 105, 1700000000000],
    ['D', 'running', 106],
    ['E', 'running', 107],
    ['E', 'running', null],
  ]);
  assert.deepEqual(await shellTaskCounts(path, new Set([102, 103, 104, 105, 106, 999]), 'H'), {
    A: { tasks: 1, servers: 2 },
    D: { tasks: 0, servers: 1 },
    E: { tasks: 2, servers: 0 },
  });
});

test('shell-tasks: a missing database counts nothing', async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'bbs-shell-')), 'absent.db');
  assert.deepEqual(await shellTaskCounts(path), {});
});

test('shell-tasks: a database without running tasks counts nothing', async () => {
  const path = await tasksDb([['A', 'success', 101], ['B', 'running', 102, 1700000000000]]);
  assert.deepEqual(await shellTaskCounts(path), {});
});

test('stopServers: signals only listening process groups of running tasks of that thread', async () => {
  const path = await tasksDb([
    ['A', 'running', 101],
    ['A', 'running', 102],
    ['A', 'success', 103],
    ['A', 'running', 104, 1700000000000],
    ['B', 'running', 105],
    ['A', 'running', null],
  ]);
  const signalled = [];
  const stopped = await stopServers('A', path, new Set([102, 103, 104, 105]), (pgid) => signalled.push(pgid), 'H', () => true);
  assert.deepEqual(stopped, [102]);
  assert.deepEqual(signalled, [102]);
});

test('stopServers: no running task and a missing database signal nothing', async () => {
  const signalled = [];
  const path = await tasksDb([['A', 'success', 101]]);
  assert.deepEqual(await stopServers('A', path, new Set([101]), (pgid) => signalled.push(pgid), 'H', () => true), []);
  assert.deepEqual(await stopServers('A', join(await mkdtemp(join(tmpdir(), 'bbs-shell-')), 'absent.db'), new Set([101]), (pgid) => signalled.push(pgid), 'H', () => true), []);
  assert.deepEqual(signalled, []);
});

test('waitGone: true once every group is gone, false at the timeout, nothing to wait for is instant', async () => {
  let polls = 0;
  assert.equal(await waitGone([7], 1000, () => ++polls < 3, 1), true);
  assert.equal(polls, 3);
  assert.equal(await waitGone([7], 20, () => true, 5), false);
  assert.equal(await waitGone([], 20, () => true, 5), true);
});

test('stopServers: a task of another machine is never signalled, even when its pid matches a local listener', async () => {
  const path = await tasksDb([['A', 'running', 201, null, 'host_remote'], ['A', 'running', 202]]);
  const signalled = [];
  assert.deepEqual(await stopServers('A', path, new Set([201, 202]), (pgid) => signalled.push(pgid), 'H', () => true), [202]);
  assert.deepEqual(signalled, [202]);
});

test('stopServers: a pid that is not a shell-tasks supervisor is never signalled', async () => {
  const path = await tasksDb([['A', 'running', 301]]);
  const signalled = [];
  assert.deepEqual(await stopServers('A', path, new Set([301]), (pgid) => signalled.push(pgid), 'H', () => false), []);
  assert.deepEqual(signalled, []);
});

test('stopServers: a group that exited meanwhile (ESRCH) is skipped, the others still get the signal', async () => {
  const path = await tasksDb([['A', 'running', 401], ['A', 'running', 402]]);
  const signalled = [];
  const gone = (pgid) => {
    if (pgid === 401) throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' });
    signalled.push(pgid);
  };
  assert.deepEqual(await stopServers('A', path, new Set([401, 402]), gone, 'H', () => true), [402]);
  assert.deepEqual(signalled, [402]);
});

test('shell-tasks: a task of another machine counts as a plain task, never as a server', async () => {
  const path = await tasksDb([['A', 'running', 501, null, 'host_remote']]);
  assert.deepEqual(await shellTaskCounts(path, new Set([501]), 'H'), { A: { tasks: 1, servers: 0 } });
});

/** Runs `job` with only `tools` (name → shell script) on PATH; `tools` may be empty. PATH is restored afterwards. */
async function withTools(tools, job) {
  const dir = await mkdtemp(join(tmpdir(), 'bbs-path-'));
  for (const [name, body] of Object.entries(tools)) await writeFile(join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const before = process.env.PATH;
  process.env.PATH = dir;
  try {
    return await job(dir);
  } finally {
    process.env.PATH = before;
  }
}

test('stopServers: its own ps check lets only a shell-tasks supervisor through', async () => {
  const path = await tasksDb([['A', 'running', 601], ['A', 'running', 602], ['A', 'running', 603]]);
  const signalled = [];
  // ps gets: -o command= -p <pid>. 602 is a reused pid, 603 no longer exists.
  const ps = 'case "$4" in 601) echo "node host.js --shell-task-supervisor";; 602) echo "vim notes.txt";; *) exit 1;; esac';
  await withTools({ ps }, async () => {
    assert.deepEqual(await stopServers('A', path, new Set([601, 602, 603]), (pgid) => signalled.push(pgid), 'H'), [601]);
  });
  assert.deepEqual(signalled, [601]);
});

test('stopServers: takes a fresh lsof listing, not the one a count started earlier', async () => {
  const path = await tasksDb([['A', 'running', 611]]);
  const signalled = [];
  // The first listing still shows 611 listening, every later one does not.
  const lsof = 'd=$(/usr/bin/dirname "$0"); echo run >> "$d/log"; if [ -e "$d/seen" ]; then exit 1; fi; : > "$d/seen"; /bin/sleep 0.3; printf "p612\\ng611\\n"';
  await withTools({ lsof }, async (dir) => {
    const counting = shellTaskCounts(path, undefined, 'H');
    while ((await readFile(join(dir, 'log'), 'utf8').catch(() => '')) === '') await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(await stopServers('A', path, undefined, (pgid) => signalled.push(pgid), 'H', () => true), []);
    assert.deepEqual(await counting, { A: { tasks: 0, servers: 1 } });
    assert.equal(await readFile(join(dir, 'log'), 'utf8'), 'run\nrun\n');
  });
  assert.deepEqual(signalled, []);
});

test('stopServers: without lsof it signals nothing and says why', async () => {
  const path = await tasksDb([['A', 'running', 621]]);
  const signalled = [];
  await withTools({}, async () => {
    await assert.rejects(async () => stopServers('A', path, undefined, (pgid) => signalled.push(pgid), 'H', () => true), /lsof is not installed/);
  });
  assert.deepEqual(signalled, []);
});

/** A second copy of the module whose child processes time out ten times sooner than the module asks. */
async function withShortTimeouts() {
  const { execFile } = childProcess;
  const run = promisify(execFile);
  const hurried = () => {};
  hurried[promisify.custom] = (file, args, options) => run(file, args, options?.timeout === undefined ? options : { ...options, timeout: options.timeout / 10 });
  childProcess.execFile = hurried;
  syncBuiltinESMExports();
  try {
    return await import('../shell-tasks-server.ts?short-timeouts');
  } finally {
    childProcess.execFile = execFile;
    syncBuiltinESMExports();
  }
}

test('a hung lsof fails the count at the timeout and the next count starts a new one; a stop signals nothing', async () => {
  const hurried = await withShortTimeouts();
  const path = await tasksDb([['A', 'running', 631]]);
  const signalled = [];
  // Hangs while the file `hang` exists.
  const lsof = 'echo g631; if [ -e "$(/usr/bin/dirname "$0")/hang" ]; then exec /bin/sleep 4; fi';
  await withTools({ lsof, hang: '' }, async (dir) => {
    const killed = { killed: true, signal: 'SIGTERM' };
    await assert.rejects(hurried.shellTaskCounts(path, undefined, 'H'), killed);
    await assert.rejects(hurried.stopServers('A', path, undefined, (pgid) => signalled.push(pgid), 'H', () => true), killed);
    await rm(join(dir, 'hang'));
    assert.deepEqual(await hurried.shellTaskCounts(path, undefined, 'H'), { A: { tasks: 0, servers: 1 } });
  });
  assert.deepEqual(signalled, []);
});

test('stopServers: a hung ps confirms no supervisor, so nothing is signalled', async () => {
  const hurried = await withShortTimeouts();
  const path = await tasksDb([['A', 'running', 641]]);
  const signalled = [];
  await withTools({ ps: 'echo "node host.js --shell-task-supervisor"; exec /bin/sleep 2' }, async () => {
    assert.deepEqual(await hurried.stopServers('A', path, new Set([641]), (pgid) => signalled.push(pgid), 'H'), new Map());
  });
  assert.deepEqual(signalled, []);
});

test('stopServers: hands over the start time of each signalled task', async () => {
  const path = await tasksDb([['A', 'running', 651], ['A', 'running', 652]]);
  assert.deepEqual(await stopServersRaw('A', path, new Set([652]), () => {}, 'H', () => true), new Map([[652, 5000]]));
});

const T0 = 1_000_000_000;
const uid = process.getuid();
const proc = (pid, pgid, more = {}) => ({ pid, pgid, uid, startedAt: T0, command: 'bun', ...more });

/** Runs `finishStop` for `groups` over fake processes; a SIGKILL removes one unless it is in `unkillable`. */
async function finish(groups, procs, { unkillable = [], onList = () => {} } = {}) {
  let alive = procs;
  const killed = [];
  const list = async () => {
    alive = onList(alive) ?? alive;
    return alive;
  };
  const kill = (pid) => {
    killed.push(pid);
    if (!unkillable.includes(pid)) alive = alive.filter((p) => p.pid !== pid);
  };
  const exited = await finishStop(new Map(groups), 10, list, kill, 10, 1);
  return { exited, killed };
}

test('finishStop: SIGKILL goes to the survivors of the stopped group, never to its supervisor or another group', async () => {
  const procs = [proc(700, 700), proc(701, 700), proc(702, 700), proc(800, 800), proc(801, 800)];
  assert.deepEqual(await finish([[700, T0]], procs), { exited: true, killed: [701, 702] });
});

test('finishStop: no SIGKILL when SIGTERM was enough, even while the supervisor still lives', async () => {
  let lists = 0;
  const onList = (alive) => (++lists === 3 ? alive.filter((p) => p.pid !== 701) : alive);
  assert.deepEqual(await finish([[700, T0]], [proc(700, 700), proc(701, 700)], { onList }), { exited: true, killed: [] });
  assert.deepEqual(await finish([[700, T0]], []), { exited: true, killed: [] });
  assert.deepEqual(await finish([], [proc(701, 700)]), { exited: true, killed: [] });
});

test('finishStop: a member of another user, one older than the task, pid 1 and this process are never signalled', async () => {
  for (const member of [proc(701, 700, { uid: uid + 1 }), proc(701, 700, { startedAt: T0 - 2001 }), proc(1, 700), proc(process.pid, 700)]) {
    assert.deepEqual(await finish([[700, T0]], [proc(700, 700), member]), { exited: false, killed: [] });
  }
  // ps cuts the start time to a whole second, so a process of the task may look slightly older than it.
  assert.deepEqual(await finish([[700, T0]], [proc(701, 700, { startedAt: T0 - 999 })]), { exited: true, killed: [701] });
});

test("finishStop: the supervisor's own ps is not a survivor", async () => {
  const ps = proc(702, 700, { command: 'ps', uid: 0 });
  assert.deepEqual(await finish([[700, T0]], [proc(700, 700), ps]), { exited: true, killed: [] });
});

test('finishStop: a survivor of SIGKILL is reported, one that exited before its signal is not an error', async () => {
  assert.deepEqual(await finish([[700, T0]], [proc(701, 700)], { unkillable: [701] }), { exited: false, killed: [701] });
  let alive = [proc(701, 700)];
  const gone = () => {
    alive = [];
    throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' });
  };
  assert.equal(await finishStop(new Map([[700, T0]]), 5, async () => alive, gone, 5, 1), true);
});

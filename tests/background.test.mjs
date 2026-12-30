// ACP background stopgap: transcript parsing, merge into activity, server tracking on thread events.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, writeFile, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MAX_TASK_AGE_MS, runningTaskStarts, withBackground } from '../lib/background.ts';
import { trackBackground } from '../background-server.ts';

const T0 = Date.parse('2026-12-06T18:10:45.260Z');
const iso = (ms) => new Date(ms).toISOString();
// Line shapes copied from real agent transcripts.
const bash = (id, at = T0) => JSON.stringify({ type: 'user', timestamp: iso(at), toolUseResult: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: id } });
const agent = (id, at = T0) => JSON.stringify({ type: 'user', timestamp: iso(at), toolUseResult: { isAsync: true, status: 'async_launched', agentId: id, description: 'review' } });
const notified = (id) => JSON.stringify({ type: 'queue-operation', operation: 'enqueue', timestamp: iso(T0 + 60_000), content: `<task-notification>\n<task-id>${id}</task-id>\n<status>completed</status>\n</task-notification>` });
const quoted = (id) => JSON.stringify({ type: 'assistant', timestamp: iso(T0 + 60_000), message: { role: 'assistant', content: [{ type: 'text', text: `the notice said <task-id>${id}</task-id>` }] } });
const stopped = (id) => JSON.stringify({ type: 'user', timestamp: iso(T0 + 60_000), toolUseResult: { message: `Successfully stopped task: ${id} (sleep 90)`, task_id: id, task_type: 'local_bash' } });
const lines = (...rows) => rows.join('\n') + '\n';

test('a background Bash without an end record runs', () => {
  assert.deepEqual(runningTaskStarts(lines(bash('b1')), T0 + 1000), [T0]);
});

test('a quoted task-id outside a notification does not end the task', () => {
  assert.deepEqual(runningTaskStarts(lines(bash('b1'), quoted('b1')), T0 + 120_000), [T0]);
});

test('a notification ends the task', () => {
  assert.deepEqual(runningTaskStarts(lines(bash('b1'), notified('b1')), T0 + 120_000), []);
});

test('TaskStop ends the task', () => {
  assert.deepEqual(runningTaskStarts(lines(bash('b1'), stopped('b1')), T0 + 120_000), []);
});

test('a background Agent counts until notified', () => {
  assert.equal(runningTaskStarts(lines(agent('a1'), bash('b1'), notified('b1')), T0 + 1000).length, 1);
});

test('a task older than the agent limit is dead', () => {
  assert.deepEqual(runningTaskStarts(lines(bash('b1')), T0 + MAX_TASK_AGE_MS), []);
});

test('a half-written last line is ignored', () => {
  const text = lines(bash('b1')) + bash('b2').slice(0, 40);
  assert.deepEqual(runningTaskStarts(text, T0 + 1000), [T0]);
});

test('withBackground adds tasks, exposes servers separately and keeps untouched threads as the same object', () => {
  const a = { id: 'a', activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 1 } };
  const b = { id: 'b', activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 0 } };
  const c = { ...b, id: 'c' };
  const d = { ...b, id: 'd' };
  const [ra, rb, rc, rd] = withBackground([a, b, c, d], {
    a: { tasks: 2, servers: 1 },
    c: { tasks: 0, servers: 2 },
    d: { tasks: 0, servers: 0 },
  });
  assert.equal(ra.activity.backgroundCommands, 3);
  assert.equal(ra.servers, 1);
  assert.equal(rb, b);
  assert.equal(rc.activity.backgroundCommands, 0);
  assert.equal(rc.servers, 2);
  assert.equal(rd, d);
  assert.equal(a.activity.backgroundCommands, 1);
});

test('withBackground gives the same object for the same thread and numbers, a new one when either changes', () => {
  const a = { id: 'a', activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 1 } };
  const merge = (thread, tasks, servers) => withBackground([thread], { a: { tasks, servers } })[0];
  const first = merge(a, 2, 1);
  assert.equal(merge(a, 2, 1), first);
  assert.equal(merge(a, 3, 1).activity.backgroundCommands, 4);
  assert.equal(merge(a, 3, 2).servers, 2);
  const changed = merge({ ...a, title: 'new' }, 3, 2);
  assert.equal(changed.title, 'new');
  assert.equal(changed.activity.backgroundCommands, 4);
});

// Agent session ids are UUIDs; derive a stable one per test thread id.
const uuidOf = (threadId) => `00000000-0000-4000-8000-${Buffer.from(threadId).toString('hex').padStart(12, '0')}`;

async function bootTracker({ threads = [], files = {}, sessionOf = uuidOf, shellTasksDb, listenerGroups, hostId, stopWaitMs } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'bbs-bg-'));
  await mkdir(join(dir, '-Users-x-proj'));
  // Never read the real ~/.bb shell-tasks database: default to a path that does not exist.
  const shellDb = shellTasksDb ?? join(dir, 'no-shell-tasks.db');
  for (const [threadId, text] of Object.entries(files)) await writeFile(join(dir, '-Users-x-proj', `${uuidOf(threadId)}.jsonl`), text);
  const w = { events: {}, warns: [], invalidations: 0, disposers: [], kv: new Map(), sent: [] };
  const bb = {
    log: { warn: (m) => w.warns.push(m) },
    rpc: { experimental_invalidate: () => { w.invalidations += 1; } },
    events: { on(name, handler) { (w.events[name] ??= []).push(handler); } },
    onDispose: (fn) => w.disposers.push(fn),
    storage: { kv: { get: async (k) => w.kv.get(k), set: async (k, v) => { w.kv.set(k, v); } } },
    sdk: {
      plugins: { callRpc: async (args) => { w.sent.push(args); return { ok: true, channels: ['desktop'] }; } },
      threads: {
        list: async (args) => (args.threadIds === undefined ? threads : threads.filter((t) => args.threadIds.includes(t.id))),
        events: { list: async ({ threadId }) => [{ type: 'thread/identity', data: { providerThreadId: sessionOf(threadId) } }] },
      },
    },
  };
  const tracker = trackBackground(bb, dir, shellDb, listenerGroups, hostId, stopWaitMs);
  w.transcript = (threadId) => join(dir, '-Users-x-proj', `${uuidOf(threadId)}.jsonl`);
  w.emit = (name, thread) => Promise.all((w.events[name] ?? []).map((h) => h({ thread })));
  w.counts = tracker.counts;
  w.stop = tracker.stop;
  w.dispose = () => w.disposers.forEach((fn) => fn());
  return w;
}

const quiet = { activeBackgroundAgentCount: 0, activeBackgroundCommandCount: 0, activePlanModeCount: 0, activeWorkflowCount: 0 };
const acp = (id, activity = quiet) => ({ id, providerId: 'acp-agent', status: 'idle', updatedAt: Date.now(), activity });

test('server: an ACP thread going idle with a running task counts; active clears it', async () => {
  const w = await bootTracker();
  const now = Date.now();
  await writeFile(w.transcript('t1'), lines(bash('b1', now)));
  await w.emit('thread.idle', acp('t1'));
  assert.deepEqual(await w.counts(), { t1: { tasks: 1, servers: 0 } });
  await w.emit('thread.active', acp('t1'));
  assert.deepEqual(await w.counts(), {});
  // idle: one call from the event, one from the count change; active: the same pair.
  assert.equal(w.invalidations, 4);
  w.dispose();
});

test('server: shell-tasks counts merge into counts() for any provider, ACP work adds only to tasks', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bbs-shell-'));
  const shellDb = join(dir, 'data.db');
  const db = new DatabaseSync(shellDb);
  db.exec('create table tasks (id text primary key, thread_id text, host_id text default \'H\', status text, pid integer, cleared_at integer)');
  const insert = db.prepare('insert into tasks (id, thread_id, status, pid) values (?, ?, ?, ?)');
  insert.run('s1', 't1', 'running', 101);
  insert.run('s2', 't2', 'running', 102);
  insert.run('s3', 't1', 'running', 103);
  insert.run('s4', 't3', 'running', 104);
  db.close();
  const w = await bootTracker({ shellTasksDb: shellDb, listenerGroups: new Set([103, 104]), hostId: 'H' });
  await writeFile(w.transcript('t1'), lines(bash('b1', Date.now())));
  await w.emit('thread.idle', acp('t1'));
  assert.deepEqual(await w.counts(), {
    t1: { tasks: 2, servers: 1 },
    t2: { tasks: 1, servers: 0 },
    t3: { tasks: 0, servers: 1 },
  });
  w.dispose();
});

test('server: the notification turn ends the count at its own idle', async () => {
  const w = await bootTracker();
  const now = Date.now();
  await writeFile(w.transcript('t1'), lines(bash('b1', now)));
  await w.emit('thread.idle', acp('t1'));
  await appendFile(w.transcript('t1'), lines(notified('b1')));
  await w.emit('thread.active', acp('t1'));
  await w.emit('thread.idle', acp('t1'));
  assert.deepEqual(await w.counts(), {});
  w.dispose();
});

test('server: other providers and missing transcripts count nothing, no warning', async () => {
  const w = await bootTracker();
  await writeFile(w.transcript('t1'), lines(bash('b1', Date.now())));
  await w.emit('thread.idle', { ...acp('t1'), providerId: 'other-agent' });
  await w.emit('thread.idle', acp('t2'));
  assert.deepEqual(await w.counts(), {});
  assert.deepEqual(w.warns, []);
  w.dispose();
});

test('server: startup recounts recently idle ACP threads', async () => {
  const w = await bootTracker({ threads: [acp('t1')], files: { t1: lines(bash('b1', Date.now())) } });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(await w.counts(), { t1: { tasks: 1, servers: 0 } });
  w.dispose();
});

test('server: once bb reports the task itself, the stopgap turns off and notifies once', async () => {
  const native = acp('t1', { ...quiet, activeBackgroundCommandCount: 1 });
  const w = await bootTracker({ threads: [native] });
  await new Promise((resolve) => setTimeout(resolve, 20)); // startup scan: no transcript yet
  await writeFile(w.transcript('t1'), lines(bash('b1', Date.now())));
  await w.emit('thread.idle', native);
  assert.deepEqual(await w.counts(), {});
  assert.equal(w.kv.get('acpBackgroundNative'), true);
  assert.equal(w.sent.length, 1);
  assert.equal(w.sent[0].pluginId, 'push-notifications');
  assert.equal(w.sent[0].input.threadId, 't1');
  await w.emit('thread.idle', native);
  assert.equal(w.sent.length, 1);
  w.dispose();
});

test('server: a stored flag keeps the stopgap off after restart', async () => {
  const w = await bootTracker();
  w.kv.set('acpBackgroundNative', true);
  await writeFile(w.transcript('t1'), lines(bash('b1', Date.now())));
  await w.emit('thread.idle', acp('t1'));
  assert.deepEqual(await w.counts(), {});
  assert.equal(w.sent.length, 0);
  w.dispose();
});

test('server: a thread turning active during a recount keeps no stale count', async () => {
  const w = await bootTracker();
  await writeFile(w.transcript('t1'), lines(bash('b1', Date.now())));
  const idle = w.emit('thread.idle', acp('t1'));
  await w.emit('thread.active', acp('t1'));
  await idle;
  assert.deepEqual(await w.counts(), {});
  w.dispose();
});

test('server: two threads hitting native reports at once send one notification', async () => {
  const busy = { ...quiet, activeBackgroundCommandCount: 1 };
  const w = await bootTracker({ threads: [acp('t1', busy), acp('t2', busy)] });
  await new Promise((resolve) => setTimeout(resolve, 20));
  await writeFile(w.transcript('t1'), lines(bash('b1', Date.now())));
  await writeFile(w.transcript('t2'), lines(bash('b2', Date.now())));
  await Promise.all([w.emit('thread.idle', acp('t1', busy)), w.emit('thread.idle', acp('t2', busy))]);
  assert.equal(w.sent.length, 1);
  w.dispose();
});

test('server: a session id that is not a UUID never becomes a path', async () => {
  const w = await bootTracker({ sessionOf: (threadId) => `../-Users-x-proj/${uuidOf(threadId)}` });
  await writeFile(w.transcript('t1'), lines(bash('b1', Date.now())));
  await w.emit('thread.idle', acp('t1'));
  assert.deepEqual(await w.counts(), {});
  w.dispose();
});

/** A shell-tasks database with one server task (group 103) and one plain task (group 101) of thread t1. */
async function serverTasksDb() {
  const path = join(await mkdtemp(join(tmpdir(), 'bbs-shell-')), 'data.db');
  const db = new DatabaseSync(path);
  db.exec("create table tasks (id text primary key, thread_id text, host_id text default 'H', status text, pid integer, cleared_at integer)");
  db.exec("insert into tasks (id, thread_id, status, pid) values ('s1', 't1', 'running', 101), ('s2', 't1', 'running', 103)");
  db.close();
  return path;
}

/** Runs `job` with PATH holding only a fake `lsof` (a shell script body), or nothing at all; restores PATH. */
async function withLsof(body, job) {
  const dir = await mkdtemp(join(tmpdir(), 'bbs-path-'));
  if (body !== null) await writeFile(join(dir, 'lsof'), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const before = process.env.PATH;
  process.env.PATH = dir;
  try {
    return await job(dir);
  } finally {
    process.env.PATH = before;
  }
}
const SLOW_LSOF = 'echo run >> "$(/usr/bin/dirname "$0")/log"; /bin/sleep 0.3; printf "p900\\ng103\\n"';

test('server: a slow lsof does not block the event loop', async () => {
  const w = await bootTracker({ shellTasksDb: await serverTasksDb(), hostId: 'H' });
  await withLsof(SLOW_LSOF, async () => {
    let ticks = 0;
    const timer = setInterval(() => { ticks += 1; }, 10);
    const counts = await w.counts();
    clearInterval(timer);
    assert.deepEqual(counts, { t1: { tasks: 1, servers: 1 } });
    assert.ok(ticks >= 5, `the timer fired ${ticks} times during a 300 ms lsof`);
  });
  w.dispose();
});

test('server: concurrent counts() share one lsof, a later one starts its own', async () => {
  const w = await bootTracker({ shellTasksDb: await serverTasksDb(), hostId: 'H' });
  await withLsof(SLOW_LSOF, async (dir) => {
    const expected = { t1: { tasks: 1, servers: 1 } };
    assert.deepEqual(await Promise.all([w.counts(), w.counts(), w.counts()]), [expected, expected, expected]);
    assert.equal(await readFile(join(dir, 'log'), 'utf8'), 'run\n');
    assert.deepEqual(await w.counts(), expected);
    assert.equal(await readFile(join(dir, 'log'), 'utf8'), 'run\nrun\n');
  });
  w.dispose();
});

test('server: without lsof every task counts as a plain task and one warning is logged', async () => {
  const w = await bootTracker({ shellTasksDb: await serverTasksDb(), hostId: 'H' });
  await withLsof(null, async () => {
    const expected = { t1: { tasks: 2, servers: 0 } };
    assert.deepEqual(await Promise.all([w.counts(), w.counts()]), [expected, expected]);
    assert.deepEqual(await w.counts(), expected);
  });
  assert.equal(w.warns.length, 1);
  assert.match(w.warns[0], /lsof is not installed.*servers are not detected/);
  w.dispose();
});

test('server: any other lsof failure is logged and rejects', async () => {
  const w = await bootTracker({ shellTasksDb: await serverTasksDb(), hostId: 'H' });
  await withLsof('echo "lsof: broken" >&2; exit 2', async () => {
    await assert.rejects(async () => w.counts(), /lsof/);
  });
  assert.equal(w.warns.length, 1);
  assert.match(w.warns[0], /background_get.*lsof/s);
  w.dispose();
});

// Like the shell-tasks supervisor: leads the group, ignores SIGTERM, reports its command's end and then exits itself.
const STUBBORN_SERVER = `
  process.on('SIGTERM', () => {});
  require('node:net').createServer().listen(0, '127.0.0.1', () => console.log('ready ' + process.pid));`;
const SUPERVISOR = `
  process.on('SIGTERM', () => {});
  require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(STUBBORN_SERVER)}], { stdio: 'inherit' })
    .on('exit', (code, signal) => console.log('ended by ' + signal));`;

test('server: stop ends a server that ignores SIGTERM and lets its supervisor finish by itself', async () => {
  const startedAt = Date.now();
  const leader = spawn(process.execPath, ['-e', SUPERVISOR, '--', '--shell-task-supervisor'], { detached: true, stdio: ['ignore', 'pipe', 'inherit'] });
  const closed = once(leader, 'close');
  let output = '';
  leader.stdout.setEncoding('utf8').on('data', (chunk) => { output += chunk; });
  try {
    while (!output.includes('ready ')) await once(leader.stdout, 'data');
    const child = Number(/ready (\d+)/.exec(output)[1]);
    const shellTasksDb = join(await mkdtemp(join(tmpdir(), 'bbs-shell-')), 'data.db');
    const db = new DatabaseSync(shellTasksDb);
    db.exec('create table tasks (thread_id text, host_id text, status text, pid integer, started_at integer, cleared_at integer)');
    db.prepare("insert into tasks values ('t1', 'H', 'running', ?, ?, null)").run(leader.pid, startedAt);
    db.close();
    const w = await bootTracker({ shellTasksDb, listenerGroups: new Set([leader.pid]), hostId: 'H', stopWaitMs: 500 });
    assert.deepEqual(await w.stop('t1'), { stopped: 1, exited: true });
    assert.deepEqual(await closed, [0, null]); // the supervisor exited by itself, no signal ended it
    assert.match(output, /ended by SIGKILL/);
    assert.throws(() => process.kill(child, 0), { code: 'ESRCH' });
    w.dispose();
  } finally {
    // Only the group this test spawned, and only while its leader still runs.
    if (leader.exitCode === null && leader.signalCode === null) process.kill(-leader.pid, 'SIGKILL');
  }
});

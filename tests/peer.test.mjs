// The second laptop: mapping, ownership of marks, and the reader against a fake CLI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PREFS, applyOps, diffPrefs, inboxSections } from '../lib/model.ts';
import { PEER_PERSONAL, aliasHost, mergeHosts, mergePrefs, mergeProjects, opsToPeer, parsePeerThread, peerIds, peerRows, peerServer, splitOps } from '../lib/peer.ts';
import { trackPeer } from '../peer-server.ts';

const raw = (id, extra = {}) => ({
  id, projectId: 'p-air', title: id, titleFallback: null, status: 'idle', visibility: 'visible', archivedAt: null, deletedAt: null, parentThreadId: null,
  queuedWork: 'none', hasPendingInteraction: false, lastReadAt: 100, latestAttentionAt: 100, createdAt: 1, updatedAt: 100, environmentHostId: 'air',
  activity: { activeBackgroundAgentCount: 0, activeBackgroundCommandCount: 0, activeWorkflowCount: 0 }, ...extra,
});
const snapshot = (extra = {}) => ({
  url: 'https://air.example', hostId: 'air', name: 'Air', selfId: 'pro-on-air', aliasId: 'air-here', online: true, lastOkAt: 5,
  threads: [parsePeerThread(raw('t-air'))], projects: [{ id: 'p-air', name: 'Site' }, { id: PEER_PERSONAL, name: 'Personal' }], prefs: DEFAULT_PREFS, ...extra,
});
const pro = { id: 'pro', name: 'Pro', status: 'connected', lastSeenAt: null };

test('a listed thread keeps its state; hidden and archived ones are dropped', () => {
  assert.equal(parsePeerThread(raw('a', { visibility: 'hidden' })), null);
  assert.equal(parsePeerThread(raw('a', { archivedAt: 5 })), null);
  assert.equal(parsePeerThread(raw('a', { latestAttentionAt: 101 })).isUnread, true);
  assert.equal(parsePeerThread(raw('a')).isUnread, false);
  assert.equal(parsePeerThread(raw('a', { projectId: 'proj_personal' })).projectId, PEER_PERSONAL);
});

test('one tab per laptop, offline peer included', () => {
  const here = [pro, { id: 'air-here', name: 'Air', status: 'connected', lastSeenAt: 1 }];
  assert.deepEqual(mergeHosts(here, snapshot()).map((h) => [h.id, h.status]), [['pro', 'connected'], ['air', 'connected']]);
  assert.deepEqual(mergeHosts(here, snapshot({ online: false })).map((h) => h.status), ['connected', 'disconnected']);
  assert.deepEqual(mergeHosts(here, null), here);
});

test('threads sit under the laptop that runs them', () => {
  const peer = snapshot({ threads: [parsePeerThread(raw('a')), parsePeerThread(raw('b', { environmentHostId: 'pro-on-air' })), parsePeerThread(raw('c', { environmentHostId: null }))] });
  assert.deepEqual(peerRows(peer, pro).map((t) => t.host.id), ['air', 'pro', 'air']);
  assert.equal(aliasHost([{ host: { id: 'air-here', name: 'x' } }], peer)[0].host.id, 'air');
});

test('a thread moved to the peer tab keeps its object until the thread or the peer changes', () => {
  const own = { id: 't', host: { id: 'air-here', name: 'x' } };
  const move = (thread, extra) => aliasHost([thread], snapshot(extra))[0];
  const first = move(own);
  assert.deepEqual(first, { id: 't', host: { id: 'air', name: 'Air' } });
  assert.equal(move(own), first);
  assert.equal(move(own, { name: 'Air 2' }).host.name, 'Air 2');
  assert.equal(move(own, { hostId: 'air-2' }).host.id, 'air-2');
  assert.equal(move({ ...own, title: 'new' }).title, 'new');
});

test('an unchanged thread keeps its row object in every new snapshot, a changed one never shows old data', () => {
  const threads = (over = {}) => [parsePeerThread(raw('a', over)), parsePeerThread(raw('b'))];
  const rows = (list, extra) => new Map(peerRows(snapshot({ threads: list, ...extra }), pro).map((row) => [row.id, row]));
  const first = rows(threads());
  // New objects with the same content, in another order.
  const second = rows(threads().reverse(), { lastOkAt: 6 });
  assert.equal(second.get('a').displayTitle, 'a');
  assert.equal(second.get('a'), first.get('a'));
  assert.equal(second.get('b'), first.get('b'));
  const third = rows(threads({ title: 'new' }));
  assert.equal(third.get('a').displayTitle, 'new');
  assert.equal(third.get('b'), first.get('b'));
  assert.equal(rows(threads(), { name: 'Air 2' }).get('b').host.name, 'Air 2');
  // A thread that left the snapshot is forgotten.
  const before = rows(threads()).get('a');
  rows([]);
  const back = rows(threads()).get('a');
  assert.deepEqual(back, before);
  assert.notEqual(back, before);
});

test('both laptops land in one list, same-named projects stay apart', () => {
  const projects = mergeProjects([{ id: 'p-pro', name: 'Site' }, { id: 'proj_personal', name: 'Личное' }], snapshot());
  assert.deepEqual(projects.map((p) => p.name), ['Site', 'Личное', 'Site · Air', 'Личное · Air']);
  const own = { ...peerRows(snapshot(), pro)[0], id: 't-pro', projectId: 'p-pro', peer: undefined };
  const sections = inboxSections([own, ...peerRows(snapshot(), pro)], projects, DEFAULT_PREFS);
  assert.deepEqual(sections.projects.map((s) => s.project.id).sort(), ['p-air', 'p-pro']);
});

test('a change goes only to the laptop that owns it', () => {
  const local = { ...DEFAULT_PREFS, pinned: ['p-pro'] };
  const peer = snapshot({ prefs: { ...DEFAULT_PREFS, pinned: ['p-air'], closed: { 't-air': 1 } } });
  const before = mergePrefs(local, peer.prefs);
  const ids = peerIds(peer);
  const closed = splitOps(diffPrefs(before, { ...before, closed: { ...before.closed, 't-air': 2 } }), ids, local, peer.prefs);
  assert.deepEqual(closed, { local: [], peer: [{ field: 'closed', key: 't-air', value: 2 }] });
  const unpinned = splitOps(diffPrefs(before, { ...before, pinned: ['p-air'] }), ids, local, peer.prefs);
  assert.deepEqual(unpinned, { local: [{ field: 'pinned', value: [] }], peer: [] });
  assert.deepEqual(mergePrefs(applyOps(local, unpinned.local), peer.prefs).pinned, ['p-air']);
  assert.deepEqual(opsToPeer([{ field: 'pinned', value: [PEER_PERSONAL] }]), [{ field: 'pinned', value: ['proj_personal'] }]);
});

test('section order, hidden sections and provider icons stay on the laptop they were set on', () => {
  const local = { ...DEFAULT_PREFS, sectionOrder: ['projects'] };
  const peer = snapshot({ prefs: { ...DEFAULT_PREFS, sectionOrder: ['recent'], hiddenSections: ['servers'], providerIcons: { codex: 'grok' } } });
  const before = mergePrefs(local, peer.prefs);
  assert.deepEqual([before.sectionOrder, before.hiddenSections, before.providerIcons], [['projects'], [], {}]);
  const after = { ...before, sectionOrder: [], hiddenSections: ['drafts'], providerIcons: { codex: 'openai-api' } };
  const split = splitOps(diffPrefs(before, after), peerIds(peer), local, peer.prefs);
  assert.deepEqual(split.peer, []);
  const { sectionOrder, hiddenSections, providerIcons } = applyOps(local, split.local);
  assert.deepEqual([sectionOrder, hiddenSections, providerIcons], [[], ['drafts'], { codex: 'openai-api' }]);
});

test('a peer copy saved by an older version gets the fields it lacks', async () => {
  const { sectionOrder: _a, hiddenSections: _b, providerIcons: _c, ...old } = DEFAULT_PREFS;
  const kv = new Map();
  const first = boot({}, kv);
  await first.peer.configure(config);
  await first.peer.refresh();
  const key = [...kv.keys()].find((name) => kv.get(name)?.threads !== undefined);
  kv.set(key, { ...kv.get(key), prefs: { ...old, pinned: ['p-air'] } });
  const saved = await boot({}, kv).peer.get();
  assert.deepEqual(saved.prefs, { ...DEFAULT_PREFS, pinned: ['p-air'] });
});

function boot(answers = {}, kv = new Map()) {
  const w = { calls: [], invalidated: 0, now: 1_000_000, fail: false, kv, threads: [raw('t1')], prefs: answers.prefs ?? DEFAULT_PREFS };
  const held = [];
  /** The next CLI call of this kind answers only after `release` or `reject`; `started` resolves when it is made. */
  w.hold = (key) => {
    const started = Promise.withResolvers();
    const answer = Promise.withResolvers();
    held.push({ key, started, answer });
    return { started: started.promise, release: () => answer.resolve(), reject: (message) => answer.reject(new Error(message)) };
  };
  const bb = {
    log: { warn() {} }, rpc: { experimental_invalidate() { w.invalidated += 1; } },
    storage: { kv: { get: async (k) => structuredClone(kv.get(k)), set: async (k, v) => void kv.set(k, structuredClone(v)), delete: async (k) => void kv.delete(k) } },
  };
  const run = async (_config, args) => {
    w.calls.push(args.join(' '));
    if (w.fail) throw new Error('HTTP 504');
    const key = args.slice(0, 2).join(' ');
    // A read answers with what the peer had when it was asked; a patch takes effect when its process finishes.
    const answer = reply(key);
    const index = held.findIndex((call) => call.key === key);
    if (index !== -1) {
      const [call] = held.splice(index, 1);
      call.started.resolve();
      await call.answer.promise;
    }
    if (key === 'inbox-sidebar patch') w.prefs = applyOps(w.prefs, JSON.parse(args[2]));
    return answer;
  };
  const reply = (key) => {
    if (key === 'thread list') return JSON.stringify(w.threads);
    if (key === 'machine list') return JSON.stringify([{ id: 'pro-on-air', name: 'Pro', route: { kind: 'relay' } }, { id: 'air', name: 'Air', route: null }]);
    if (key === 'project list') return JSON.stringify([{ id: 'p-air', name: 'Site' }]);
    if (key === 'inbox-sidebar export') return JSON.stringify(w.prefs);
    return '{}';
  };
  w.peer = trackPeer(bb, run, () => w.now);
  return w;
}
const config = { url: 'https://air.example', aliasId: 'air-here' };

test('without a second laptop nothing is read', async () => {
  const w = boot();
  await w.peer.refresh();
  assert.equal(await w.peer.get(), null);
  assert.deepEqual(w.calls, []);
});

test('reads the peer, stays quiet while nothing changes, turns red after two failures and keeps the list', async () => {
  const w = boot();
  await w.peer.configure(config);
  const first = await w.peer.get();
  assert.deepEqual([first.hostId, first.name, first.online, first.threads.length], ['air', 'Air', true, 1]);
  const seen = w.invalidated;
  w.now += 20_000;
  await w.peer.refresh();
  assert.equal(w.invalidated, seen);
  w.fail = true;
  w.now += 20_000;
  await w.peer.refresh();
  assert.equal((await w.peer.get()).online, true);
  w.now += 20_000;
  await w.peer.refresh();
  const down = await w.peer.get();
  assert.deepEqual([down.online, down.threads.length], [false, 1]);
  w.fail = false;
  w.now += 20_000;
  await w.peer.refresh();
  assert.equal((await w.peer.get()).online, true);
});

test('archive goes to the peer and leaves the list at once; a pending open is served once and expires', async () => {
  const w = boot();
  await w.peer.configure(config);
  w.threads = [];
  await w.peer.act('archive', 't1');
  assert.ok(w.calls.includes('thread archive t1'));
  assert.deepEqual((await w.peer.get()).threads, []);
  await w.peer.open({ projectId: PEER_PERSONAL, scope: 'air' });
  assert.ok(w.calls.includes('inbox-sidebar open-next {"projectId":"proj_personal","scope":"air"}'));
  w.peer.setPending({ threadId: 'x' });
  assert.deepEqual(w.peer.takePending(), { threadId: 'x' });
  assert.equal(w.peer.takePending(), null);
  w.peer.setPending({ threadId: 'x' });
  w.now += 60_000;
  assert.equal(w.peer.takePending(), null);
});

test('the peer is found by address, else as the built-in server of its own laptop', () => {
  const local = { id: 'l', kind: 'local', origin: 'http://127.0.0.1:1', active: false };
  const air = { id: 'a', kind: 'account', origin: 'https://air.example', active: false };
  assert.equal(peerServer([{ ...local, active: true }, air], 'https://air.example').id, 'a');
  assert.equal(peerServer([local, { ...air, active: true }], 'https://pro.example').id, 'l');
  assert.equal(peerServer([{ ...local, active: true }], 'https://air.example'), undefined);
});

test('after a restart the saved list shows at once; the first failure turns it red', async () => {
  const before = boot();
  await before.peer.configure(config);
  const w = boot({}, before.kv);
  const saved = await w.peer.get();
  assert.deepEqual([saved.online, saved.threads.length], [true, 1]);
  w.fail = true;
  await w.peer.refresh();
  assert.equal((await w.peer.get()).online, false);
});

test('on the laptop itself its own server is chosen, even when the account lists it too', () => {
  const own = { id: 'l', origin: 'http://127.0.0.1:38886', kind: 'local', active: false };
  const listed = { id: 'p', origin: 'https://pro.example', kind: 'account', active: false };
  assert.equal(peerServer([listed, own], 'https://pro.example').id, 'l');
  assert.equal(peerServer([listed, { ...own, active: true }], 'https://pro.example').id, 'p');
});

const FULL_READ_MS = 200_000;
const THREADS_READ_MS = 20_000;
const exportsOf = (w) => w.calls.filter((call) => call === 'inbox-sidebar export').length;
/** Pins a project the way the app does: the whole new list, built from the marks on screen. */
const pin = async (w, id) => {
  const { prefs } = await w.peer.get();
  return w.peer.patch(diffPrefs(prefs, { ...prefs, pinned: [...prefs.pinned, id] }));
};
const pinned = async (w) => (await w.peer.get()).prefs.pinned;
/** Lets every already possible step run. */
const settle = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

test('a mark made during a full read stays on screen, is read again and survives the next change of the same list', async () => {
  const w = boot();
  await w.peer.configure(config);
  w.now += FULL_READ_MS;
  w.threads = [raw('t1'), raw('t2')];
  const slow = w.hold('inbox-sidebar export');
  const reading = w.peer.refresh();
  await slow.started;
  await pin(w, 'p-air');
  slow.release();
  await reading;
  assert.deepEqual(await pinned(w), ['p-air']);
  assert.equal((await w.peer.get()).threads.length, 2);
  await pin(w, 'p-two');
  assert.deepEqual(w.prefs.pinned, ['p-air', 'p-two']);
  const before = exportsOf(w);
  w.now += THREADS_READ_MS;
  await w.peer.refresh();
  assert.equal(exportsOf(w), before + 1);
  assert.deepEqual(await pinned(w), ['p-air', 'p-two']);
});

test('a mark made while only threads are read stays on screen, is read again and survives the next change of the same list', async () => {
  const w = boot();
  await w.peer.configure(config);
  w.now += THREADS_READ_MS;
  const slow = w.hold('thread list');
  const reading = w.peer.refresh();
  await slow.started;
  await pin(w, 'p-air');
  slow.release();
  await reading;
  assert.deepEqual(await pinned(w), ['p-air']);
  const before = exportsOf(w);
  w.now += THREADS_READ_MS;
  await w.peer.refresh();
  assert.equal(exportsOf(w), before + 1);
  await pin(w, 'p-two');
  assert.deepEqual(w.prefs.pinned, ['p-air', 'p-two']);
  assert.deepEqual(await pinned(w), ['p-air', 'p-two']);
});

test('marks read while a change is still being sent are not taken, and the next refresh reads them again', async () => {
  const w = boot();
  await w.peer.configure(config);
  w.now += FULL_READ_MS;
  w.prefs = { ...DEFAULT_PREFS, pinned: ['p-new'] };
  const slow = w.hold('inbox-sidebar patch');
  const sending = w.peer.patch([{ field: 'closed', key: 't1', value: 1 }]);
  await slow.started;
  await w.peer.refresh();
  assert.deepEqual(await pinned(w), []);
  slow.reject('HTTP 504');
  await assert.rejects(sending, /HTTP 504/);
  w.now += THREADS_READ_MS;
  await w.peer.refresh();
  assert.deepEqual(await pinned(w), ['p-new']);
});

const colour = (color) => [{ field: 'projectStyle', key: 'p-air', value: { color } }];
const patchCalls = (w) => w.calls.filter((call) => call.startsWith('inbox-sidebar patch'));

test('quick changes reach the peer one after another, in the order they were made', async () => {
  const w = boot();
  await w.peer.configure(config);
  const slow = w.hold('inbox-sidebar patch');
  const red = w.peer.patch(colour('red'));
  const blue = w.peer.patch(colour('blue'));
  await slow.started;
  await settle();
  assert.deepEqual(patchCalls(w), [`inbox-sidebar patch ${JSON.stringify(colour('red'))}`]);
  slow.release();
  await Promise.all([red, blue]);
  assert.equal(patchCalls(w).length, 2);
  assert.equal(w.prefs.projectStyle['p-air'].color, 'blue');
  assert.equal((await w.peer.get()).prefs.projectStyle['p-air'].color, 'blue');
});

test('a failed change is reported to its own caller only and does not stop the next one', async () => {
  const w = boot();
  await w.peer.configure(config);
  const slow = w.hold('inbox-sidebar patch');
  const red = w.peer.patch(colour('red'));
  const blue = w.peer.patch(colour('blue'));
  const failed = assert.rejects(red, /HTTP 504/);
  await slow.started;
  await settle();
  assert.equal(patchCalls(w).length, 1);
  slow.reject('HTTP 504');
  await failed;
  await blue;
  assert.equal(w.prefs.projectStyle['p-air'].color, 'blue');
  assert.equal((await w.peer.get()).prefs.projectStyle['p-air'].color, 'blue');
});

// The open thread stays in «Ждут тебя»: the rule, its memory, and what the list and the menu make of it.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PREFS, inboxSections } from '../lib/model.ts';
import { answered, buttonNames, buttons, createElement, load, mount, render, resetSdk, rowIds, sdk } from './helpers/render.mjs';

const { createKeptStore, liveStates, useKeptThread } = await load('lib/kept-store.ts');
const { SidebarList } = await load('components/sidebar-list.tsx');
const { useHosts } = await load('hooks/useHosts.ts');
const { createThreadOps } = await load('hooks/thread-ops.ts');
const { undoStore } = await load('lib/undo-store.ts');
const { setHostScope } = await load('lib/view-store.ts');
const { DICTS } = await load('lib/i18n.ts');
const { change, live } = await import('./helpers/live.mjs');
const { CommandHost, registerCommands } = await load('components/command-host.tsx');
const { HeaderTitle } = await load('components/header-title.tsx');
const { useBbNavigate } = await import('./helpers/plugin-sdk-app.mjs');

const NOW = Date.now();
const thread = (id, over = {}) => ({
  id, projectId: 'p1', parentThreadId: null, displayTitle: `Title ${id}`, latestAttentionAt: NOW, queuedWork: 'none', href: `#/${id}`,
  status: 'idle', hasPendingInteraction: false, indicator: 'none', activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 0 },
  isUnread: false, isArchived: false, host: null, createdAt: NOW, updatedAt: NOW, ...over,
});
const settled = () => new Promise((resolve) => setImmediate(resolve));

/** One update of the list: what it shows for these states, then the commit. The commit must not change what was shown. */
function step(store, states, activeId) {
  const map = new Map(Object.entries(states));
  const kept = store.kept(map, activeId);
  store.commit(map, activeId);
  assert.deepEqual(store.kept(map, activeId), kept, 'the commit asks for another render');
  return kept;
}

test('kept: opened and read, it stays with its state; another thread lets it go for good', () => {
  const store = createKeptStore();
  assert.equal(step(store, { a: 'unread', b: 'done' }, null), null);
  assert.equal(step(store, { a: 'unread', b: 'done' }, 'a'), null);
  assert.deepEqual(step(store, { a: 'done', b: 'done' }, 'a'), { id: 'a', state: 'unread' });
  assert.deepEqual(step(store, { a: 'done', b: 'done' }, 'a'), { id: 'a', state: 'unread' });
  assert.equal(step(store, { a: 'done', b: 'done' }, 'b'), null);
  assert.equal(step(store, { a: 'done', b: 'done' }, 'a'), null);
});

test('kept: a failed thread keeps its error', () => {
  const store = createKeptStore();
  step(store, { a: 'failed' }, 'a');
  assert.deepEqual(step(store, { a: 'done' }, 'a'), { id: 'a', state: 'failed' });
});

test('kept: a screen without a thread is not another thread', () => {
  const store = createKeptStore();
  step(store, { a: 'unread' }, 'a');
  assert.deepEqual(step(store, { a: 'done' }, null), { id: 'a', state: 'unread' });
  assert.deepEqual(step(store, { a: 'done' }, 'a'), { id: 'a', state: 'unread' });
});

test('kept: a thread that never waited, or was read before it was opened, is not kept', () => {
  const store = createKeptStore();
  assert.equal(step(store, { a: 'done', b: 'unread' }, 'a'), null);
  step(store, { a: 'done', b: 'done' }, 'a');
  assert.equal(step(store, { a: 'done', b: 'done' }, 'b'), null);
});

test('kept: work and a question win, and the old state does not come back after them', () => {
  for (const state of ['working', 'needs']) {
    const store = createKeptStore();
    step(store, { a: 'unread' }, 'a');
    step(store, { a: 'done' }, 'a');
    assert.equal(step(store, { a: state }, 'a'), null, state);
    assert.equal(step(store, { a: 'done' }, 'a'), null, state);
    step(store, { a: 'unread' }, 'a');
    assert.deepEqual(step(store, { a: 'done' }, 'a'), { id: 'a', state: 'unread' }, state);
  }
});

test('kept: a missing thread is not kept; back again (undo of the archive), it is', () => {
  const store = createKeptStore();
  step(store, { a: 'unread' }, 'a');
  assert.equal(step(store, {}, 'a'), null);
  assert.deepEqual(step(store, { a: 'done' }, 'a'), { id: 'a', state: 'unread' });
  assert.deepEqual([...liveStates([thread('a', { isArchived: true }), thread('b')], DEFAULT_PREFS, NOW)], [['b', 'done']]);
});

test('kept: closed goes at once, undo puts it back', () => {
  const store = createKeptStore();
  step(store, { a: 'unread' }, 'a');
  step(store, { a: 'done' }, 'a');
  store.close('a');
  assert.equal(step(store, { a: 'done' }, 'a'), null);
  store.reopen('a');
  assert.deepEqual(step(store, { a: 'done' }, 'a'), { id: 'a', state: 'unread' });
});

test('kept: closed before the read arrives, it does not come back; closing another thread changes nothing', () => {
  const store = createKeptStore();
  step(store, { a: 'unread', b: 'unread' }, 'a');
  store.close('a');
  step(store, { a: 'unread', b: 'unread' }, 'a');
  assert.equal(step(store, { a: 'done', b: 'unread' }, 'a'), null);
  store.close('b');
  assert.equal(step(store, { a: 'done', b: 'unread' }, 'a'), null);
  assert.equal(step(store, { a: 'done', b: 'done' }, 'a'), null);
});

test('kept: the closed flag ends with a new finish, or with another thread', () => {
  const again = createKeptStore();
  step(again, { a: 'unread' }, 'a');
  again.close('a');
  step(again, { a: 'done' }, 'a');
  step(again, { a: 'unread' }, 'a');
  assert.deepEqual(step(again, { a: 'done' }, 'a'), { id: 'a', state: 'unread' });

  const switched = createKeptStore();
  step(switched, { a: 'unread', b: 'done' }, 'a');
  switched.close('a');
  step(switched, { a: 'unread', b: 'done' }, 'b');
  step(switched, { a: 'unread', b: 'done' }, 'a');
  assert.deepEqual(step(switched, { a: 'done', b: 'done' }, 'a'), { id: 'a', state: 'unread' });
});

test('kept: work or a question after «Закрыть» is a new event, even when the read never showed', () => {
  for (const event of ['working', 'needs']) {
    const store = createKeptStore();
    step(store, { a: 'unread' }, 'a');
    store.close('a');
    step(store, { a: event }, 'a');
    step(store, { a: 'unread' }, 'a');
    assert.deepEqual(step(store, { a: 'done' }, 'a'), { id: 'a', state: 'unread' }, event);
  }
});

test('kept: «Позже» hides it; taken back, it waits as before, but only while it is still the open one', () => {
  for (const waited of ['unread', 'failed']) {
    const store = createKeptStore();
    step(store, { a: waited, b: 'done' }, 'a');
    step(store, { a: 'done', b: 'done' }, 'a');
    assert.equal(step(store, { a: 'postponed', b: 'done' }, 'a'), null);
    assert.deepEqual(step(store, { a: 'done', b: 'done' }, 'a'), { id: 'a', state: waited });
    step(store, { a: 'postponed', b: 'done' }, 'b');
    assert.equal(step(store, { a: 'done', b: 'done' }, 'a'), null);
  }
});

test('kept: opening from the header counts like opening from the list', () => {
  const store = createKeptStore();
  store.commit(new Map([['a', 'unread'], ['b', 'unread']]), null);
  store.close('a');
  store.open('a');
  assert.equal(step(store, { a: 'done', b: 'unread' }, null), null, 'opened after «Закрыть», it stays closed');
  store.open('b');
  assert.deepEqual(step(store, { a: 'done', b: 'done' }, null), { id: 'b', state: 'unread' });
  // b was left for a moment, with no news about the threads in between: it is gone for good, and so is a's closed mark.
  store.open('a');
  store.open('b');
  assert.equal(step(store, { a: 'done', b: 'done' }, null), null);
  step(store, { a: 'unread', b: 'done' }, null);
  store.open('a');
  assert.deepEqual(step(store, { a: 'done', b: 'done' }, null), { id: 'a', state: 'unread' });
});

test('kept: a committer that does not know the open thread, or does not see it, forgets nothing', () => {
  const store = createKeptStore();
  const list = (states) => store.commit(new Map(Object.entries(states)), 'a');
  const host = (states) => store.commit(new Map(Object.entries(states)), null);
  host({ a: 'unread' });
  store.open('a');
  for (const [first, second] of [[list, host], [host, list]]) {
    first({ a: 'done', peer: 'unread' });
    second({ a: 'done' });
    first({ peer: 'unread' });
    second({});
    assert.deepEqual(store.kept(new Map([['a', 'done']]), null), { id: 'a', state: 'unread' });
  }
});

test('kept: closed from the header before the list saw it open (phone), it does not come back', () => {
  const store = createKeptStore();
  step(store, { a: 'unread', b: 'done' }, 'b');
  store.close('a');
  assert.equal(step(store, { a: 'done', b: 'done' }, 'a'), null);
});

test('kept: close, undo and a commit that opens another thread announce a change; an ordinary commit does not', () => {
  const store = createKeptStore();
  let calls = 0;
  store.subscribe(() => { calls += 1; });
  step(store, { a: 'unread' }, 'a');
  step(store, { a: 'done' }, 'a');
  assert.deepEqual([calls, store.version()], [1, 1]);
  step(store, { a: 'done' }, null);
  assert.deepEqual([calls, store.version()], [1, 1]);
  store.close('a');
  store.reopen('a');
  store.reopen('a');
  assert.deepEqual([calls, store.version()], [3, 3]);
  step(store, { a: 'done', b: 'done' }, 'b');
  assert.deepEqual([calls, store.version()], [4, 4]);
});

test('inboxSections: the kept thread waits in its old place, in the project too, and leaves «Недавние»', () => {
  const project = { id: 'p1', name: 'atlas' };
  const rows = (read) => [thread('new', { isUnread: true, updatedAt: NOW + 2 }), thread('a', { isUnread: !read, updatedAt: NOW + 1 }), thread('old', { isUnread: true })];
  const sections = (threads, kept) => inboxSections(threads, [project], DEFAULT_PREFS, '', new Set(), NOW, 0, kept);
  const ids = (items) => items.map((item) => [item.thread.id, item.state]);
  const before = sections(rows(false));
  const after = sections(rows(true), { id: 'a', state: 'unread' });
  assert.deepEqual(ids(after.waiting), [['new', 'unread'], ['a', 'unread'], ['old', 'unread']]);
  assert.deepEqual(ids(after.waiting), ids(before.waiting));
  assert.deepEqual(after.recent, []);
  assert.deepEqual(ids(after.projects[0].rows), ids(before.projects[0].rows));
  assert.deepEqual(ids(sections(rows(true), null).recent), [['a', 'done']]);
  const busy = sections([thread('a', { status: 'active' })], { id: 'a', state: 'unread' });
  assert.deepEqual([ids(busy.waiting), ids(busy.working)], [[], [['a', 'working']]]);
});

// The list itself. Each `list` call is a fresh mount, so the memory below also outlives the list, as on a phone.
let cleanups = [];
beforeEach(async () => {
  resetSdk();
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'hidden' });
  sdk.projects = [{ id: 'p1', name: 'atlas' }];
  sdk.rpc.prefs_get = answered(DEFAULT_PREFS);
  sdk.settings.projectsCollapsed = true;
  sdk.hosts = async () => ['home', 'studio'].map((id) => ({ id, name: id, status: 'connected', lastSeenAt: null }));
  sdk.config = async () => ({ primaryHostId: 'home' });
  const stop = mount(() => (useHosts(), null));
  await settled();
  stop();
});
afterEach(async () => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
  await settled(); // answers still on their way need `window`
  undoStore.dismiss();
  setHostScope(null);
  delete globalThis.window;
  delete globalThis.document;
});

const props = (activeThreadId) => ({ activeThreadId, activeProjectId: null, isCompactViewport: false, onNavigate() {}, searchQuery: '' });
function list(threads, activeThreadId) {
  sdk.threads = threads;
  const html = render(SidebarList, props(activeThreadId));
  cleanups.push(mount(SidebarList, props(activeThreadId)));
  return html;
}

test('SidebarList: the open thread stays after it is read, «Закрыть» works on it, undo returns it', () => {
  const read = [thread('k1'), thread('k2')];
  assert.deepEqual(rowIds(list([thread('k1', { isUnread: true }), thread('k2')], null)), ['k1']);
  const html = list(read, 'k1');
  assert.deepEqual(rowIds(html), ['k1']);
  assert.ok(buttonNames(html).includes('Закрыть'));

  const ops = createThreadOps({
    sdk: { threads: { markRead: async () => {}, markUnread: async () => {} } }, update() {}, thread: (id) => read.find((row) => row.id === id),
    prefs: () => DEFAULT_PREFS, t: DICTS.ru, report() {},
  });
  assert.equal(ops.canClose('k1'), true);
  assert.equal(ops.canClose('k2'), false);
  ops.close('k1');
  assert.equal(ops.canClose('k1'), false);
  assert.deepEqual(rowIds(list(read, 'k1')), []);
  undoStore.undo();
  assert.equal(ops.canClose('k1'), true);
  assert.deepEqual(rowIds(list(read, 'k1')), ['k1']);
  assert.deepEqual(rowIds(list(read, 'k2')), []);
  assert.equal(ops.canClose('k1'), false);
});

test('SidebarList: closed while still unread, the thread leaves when the read arrives', () => {
  const unread = thread('k3', { isUnread: true });
  list([unread], 'k3');
  const ops = createThreadOps({
    sdk: { threads: { markRead: async () => {} } }, update() {}, thread: () => unread, prefs: () => DEFAULT_PREFS, t: DICTS.ru, report() {},
  });
  ops.close('k3');
  assert.deepEqual(rowIds(list([unread], 'k3')), ['k3']);
  assert.deepEqual(rowIds(list([thread('k3')], 'k3')), []);
});

test('SidebarList: a machine tab that hides the open thread does not forget it', () => {
  list([thread('k6', { isUnread: true })], 'k6');
  setHostScope('studio');
  assert.deepEqual(rowIds(list([thread('k6')], 'k6')), []);
  setHostScope(null);
  assert.deepEqual(rowIds(list([thread('k6')], 'k6')), ['k6']);
});

test('useKeptThread: nothing loaded yet leaves the memory alone', () => {
  let kept;
  const Probe = ({ states, active }) => {
    kept = useKeptThread(states, active);
    return null;
  };
  const show = (states, active) => cleanups.push(mount(Probe, { states, active }));
  show(new Map([['k4', 'unread']]), 'k4');
  show(null, 'k5');
  assert.equal(kept, null);
  show(new Map([['k4', 'done']]), null);
  assert.deepEqual(kept, { id: 'k4', state: 'unread' });
});

// Mounted for real: what bb keeps on the screen together.
const screen = (component, props) => {
  const view = live(component, props);
  cleanups.push(view.unmount);
  return view;
};
const commands = new Map();
registerCommands({ commands: { register: (command) => commands.set(command.id, command) } });
/** Where Mod+Shift+J goes from this thread; null when it stays. */
function nextFrom(threadId) {
  let to = null;
  const navigate = useBbNavigate();
  const { toThread } = navigate;
  navigate.toThread = (id) => { to = id; };
  commands.get('next-waiting').run({ threadId });
  navigate.toThread = toThread;
  return to;
}
const unread = (id, over) => thread(id, { isUnread: true, ...over });

test('SidebarList: a list that failed to refresh keeps the open thread and learns nothing', () => {
  list([unread('e1')], 'e1');
  sdk.status = 'error';
  assert.deepEqual(rowIds(list([thread('e1')], 'e1')), ['e1']);
  list([thread('e1', { status: 'active' })], 'e1');
  sdk.status = 'ready';
  assert.deepEqual(rowIds(list([thread('e1')], 'e1')), ['e1']);
});

test('phone: a thread opened and read with no list on the screen waits there when the list comes back', () => {
  // `h2` starts to wait while only the header and the commands are mounted.
  sdk.threads = [thread('h1'), thread('h2')];
  const host = screen(CommandHost, {});
  const header = screen(HeaderTitle, { threadId: 'h1', projectId: 'p1' });
  sdk.threads = [thread('h1'), unread('h2')];
  host.show({});
  header.show({ threadId: 'h2', projectId: 'p1' });
  sdk.threads = [thread('h1'), thread('h2')];
  host.show({});
  assert.deepEqual(rowIds(list(sdk.threads, 'h2')), ['h2']);
  header.show({ threadId: 'h1', projectId: 'p1' });
  assert.deepEqual(rowIds(list(sdk.threads, 'h1')), []);
});

test('the thread opens and turns read in one update, commands first: it is still kept', () => {
  const Screen = ({ threadId }) => [createElement(CommandHost, { key: 'host' }), createElement(HeaderTitle, { key: 'header', threadId, projectId: 'p1' })];
  sdk.threads = [thread('s1'), unread('s2')];
  const both = screen(Screen, { threadId: 's1' });
  sdk.threads = [thread('s1'), thread('s2')];
  both.show({ threadId: 's2' });
  assert.deepEqual(rowIds(list(sdk.threads, 's2')), ['s2']);
});

test('next-waiting: from the kept thread it goes to the one below, also after «Закрыть» and undo', () => {
  const rows = (read) => ['n1', 'n2', 'n3', 'n4'].map((id, index) => thread(id, { isUnread: !(read && id === 'n3'), updatedAt: NOW - index }));
  sdk.threads = rows(false);
  const host = screen(CommandHost, {});
  const header = screen(HeaderTitle, { threadId: 'n3', projectId: 'p1' });
  sdk.threads = rows(true);
  host.show({});
  assert.equal(nextFrom('n3'), 'n4');
  change(() => commands.get('close-current').run({ threadId: 'n3' }));
  assert.equal(nextFrom('n3'), 'n1');
  change(() => undoStore.undo());
  assert.equal(nextFrom('n3'), 'n4');
  // Another thread opens with no news about the threads: n3 leaves the round.
  header.show({ threadId: 'n2', projectId: 'p1' });
  assert.equal(nextFrom('n2'), 'n4');
});

test('split screen: only the focused pane is the open thread, and moving the focus opens another one', () => {
  const Panes = () => ['w1', 'w2'].map((threadId) => createElement(HeaderTitle, { key: threadId, threadId, projectId: 'p1' }));
  const focus = (id) => { sdk.split = { panes: ['w1', 'w2'].map((threadId) => ({ paneId: threadId, threadId, isFocused: threadId === id })) }; };
  const waiting = () => rowIds(list(sdk.threads, null));
  sdk.threads = [unread('w1'), unread('w2')];
  const host = screen(CommandHost, {});
  focus('w1');
  const panes = screen(Panes, {});
  sdk.threads = [thread('w1'), unread('w2')];
  host.show({});
  assert.deepEqual(waiting(), ['w1', 'w2']);
  focus('w2');
  panes.show({});
  sdk.threads = [thread('w1'), thread('w2')];
  host.show({});
  assert.deepEqual(waiting(), ['w2']);
  // The focus goes to a pane without a thread: nothing else has been opened.
  focus(null);
  panes.show({});
  assert.deepEqual(waiting(), ['w2']);
});

test('the list alone opens another thread: the commands drop the old kept one, in a few renders', () => {
  let renders = 0;
  const List = ({ states, active }) => {
    renders += 1;
    useKeptThread(states, active);
    return null;
  };
  sdk.threads = [unread('q1'), unread('q2', { updatedAt: NOW - 1 }), thread('q3')];
  const host = screen(CommandHost, {});
  const states = new Map([['q1', 'done'], ['q2', 'unread'], ['q3', 'done']]);
  const view = screen(List, { states: new Map([...states, ['q1', 'unread']]), active: 'q1' });
  sdk.threads = [thread('q1'), unread('q2', { updatedAt: NOW - 1 }), thread('q3')];
  host.show({});
  view.show({ states, active: 'q1' });
  assert.equal(nextFrom('q2'), 'q1');
  renders = 0;
  view.show({ states, active: 'q3' });
  assert.equal(nextFrom('q2'), null);
  assert.equal(renders, 2);
});

test('SidebarList: a nested thread opens its parents once; collapsed afterwards, they stay collapsed', () => {
  const nested = [thread('root'), thread('mid', { parentThreadId: 'root' }), thread('leaf', { parentThreadId: 'mid' }), thread('other')];
  sdk.rpc.prefs_get = answered({ ...DEFAULT_PREFS, expanded: ['p1'] });
  Object.assign(sdk.settings, { projectsCollapsed: false, recentCollapsed: true });
  sdk.threads = [];
  let view = screen(SidebarList, props('leaf'));
  sdk.threads = nested;
  view.show(props('leaf'));
  assert.deepEqual(rowIds(view.html()), ['root', 'mid', 'leaf', 'other']);
  view.click('Свернуть дочерние');
  assert.deepEqual(rowIds(view.html()), ['root', 'other']);
  sdk.threads = nested.map((row) => ({ ...row }));
  view.show(props('leaf'));
  view.show(props(null));
  view.show(props('leaf'));
  assert.deepEqual(rowIds(view.html()), ['root', 'other']);
  view.unmount();
  view = screen(SidebarList, props('leaf'));
  assert.deepEqual(rowIds(view.html()), ['root', 'other']);
  // Another thread counts even when the list does not know it.
  view.show(props('unknown'));
  view.show(props('leaf'));
  assert.deepEqual(rowIds(view.html()), ['root', 'mid', 'leaf', 'other']);
});

test('SidebarList: a parent cycle does not hang, a collapsed project stays collapsed', () => {
  sdk.settings.projectsCollapsed = false;
  sdk.settings.recentCollapsed = true;
  sdk.threads = [thread('c0', { parentThreadId: 'c1' }), thread('c1', { parentThreadId: 'c2' }), thread('c2', { parentThreadId: 'c1' })];
  const view = screen(SidebarList, props('c0'));
  assert.deepEqual(rowIds(view.html()), []);
  assert.equal(buttons(view.html()).find((button) => button.name.startsWith('atlas')).expanded, 'false');
});

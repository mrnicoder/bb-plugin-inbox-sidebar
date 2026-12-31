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
const { setHostScope, toggleChildren } = await load('lib/view-store.ts');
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

test('inboxSections: the kept thread waits in its old place, in the project too, and keeps its state in «Недавние»', () => {
  const project = { id: 'p1', name: 'atlas' };
  const rows = (read) => [thread('new', { isUnread: true, updatedAt: NOW + 2 }), thread('a', { isUnread: !read, updatedAt: NOW + 1 }), thread('old', { isUnread: true })];
  const sections = (threads, kept) => inboxSections(threads, [project], DEFAULT_PREFS, '', new Set(), NOW, 0, kept);
  const ids = (items) => items.map((item) => [item.thread.id, item.state]);
  const before = sections(rows(false));
  const after = sections(rows(true), { id: 'a', state: 'unread' });
  assert.deepEqual(ids(after.waiting), [['new', 'unread'], ['a', 'unread'], ['old', 'unread']]);
  assert.deepEqual(ids(after.waiting), ids(before.waiting));
  assert.deepEqual(ids(after.recent), [['new', 'unread'], ['a', 'unread'], ['old', 'unread']]);
  assert.deepEqual(ids(after.projects[0].rows), ids(before.projects[0].rows));
  assert.deepEqual(ids(sections(rows(true), null).recent), [['new', 'unread'], ['a', 'done'], ['old', 'unread']]);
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

test('SidebarList: the sections stand in the order from the settings, hidden ones are gone, the highlight strength is on the list', () => {
  const threads = [thread('o1', { isUnread: true }), thread('o2', { status: 'active' })];
  const titles = (html) => buttonNames(html).filter((name) => /^[▸▾]/.test(name)).map((name) => name.slice(2).split(' · ')[0]);
  assert.deepEqual(titles(list(threads, null)), ['Ждут тебя', 'Работают', 'Недавние', 'Проекты']);
  assert.match(list(threads, null), /data-highlight="normal"/);
  sdk.settings.highlightStrength = 'soft';
  sdk.rpc.prefs_get = answered({ ...DEFAULT_PREFS, sectionOrder: ['projects', 'working'], hiddenSections: ['recent'] });
  const html = list(threads, null);
  assert.deepEqual(titles(html), ['Проекты', 'Работают', 'Ждут тебя']);
  assert.match(html, /data-highlight="soft"/);
  // Threads exist, but only in hidden sections: the list must not say there are none.
  sdk.rpc.prefs_get = answered({ ...DEFAULT_PREFS, hiddenSections: ['waiting', 'recent', 'projects'] });
  const empty = list([threads[0]], null);
  assert.deepEqual(titles(empty), []);
  assert.ok(empty.includes('Все треды в разделах, которые ты скрыл в настройках.') && !empty.includes('Тредов пока нет'));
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

/** The part of the list under this section header. */
const sectionOf = (view, title) => view.document.querySelectorAll('section').find((node) => node.firstChild.html.includes(` ${title}`));

test('SidebarList: a waiting thread has the same status icon in «Недавние» as in «Ждут тебя»', () => {
  sdk.settings.recentCollapsed = false;
  sdk.rpc.prefs_get = answered({ ...DEFAULT_PREFS, postponed: { i4: { at: NOW, until: null } } });
  sdk.threads = [thread('i1', { hasPendingInteraction: true }), thread('i2', { status: 'error' }), unread('i3'), unread('i4'), thread('i5')];
  const view = screen(SidebarList, props(null));
  const icons = (title) => Object.fromEntries(sectionOf(view, title).querySelectorAll('[data-bbs-row]').map((row) => [row.dataset.threadId, row.querySelector('a').firstChild.html]));
  const { i5, ...recent } = icons('Недавние');
  assert.deepEqual(recent, icons('Ждут тебя'));
  assert.deepEqual(Object.values(recent).map((html) => /bbs-s-(\w+)/.exec(html)[1]), ['needs', 'failed', 'unread', 'postponed']);
  assert.equal(new Set([i5, ...Object.values(recent)]).size, 5);
});

/** Archives the thread with the button of its row in this section; the section and the thread that then have the focus. */
function archiveFrom(t, title, id) {
  const frames = [];
  t.mock.method(globalThis, 'requestAnimationFrame', (run) => frames.push(run));
  const view = screen(SidebarList, props(null));
  Object.defineProperty(document, 'activeElement', { configurable: true, get: () => view.document.activeElement });
  document.querySelector = (selector) => view.document.querySelector(selector);
  view.press(sectionOf(view, title).querySelector(`[data-thread-id="${id}"] button[aria-label="В архив"]`));
  sdk.threads = sdk.threads.filter((row) => row.id !== id);
  view.show(props(null));
  while (frames.length > 0) frames.shift()();
  const link = document.activeElement;
  assert.equal(link?.nodeName, 'a');
  const place = ['Ждут тебя', 'Недавние', 'Проекты'].find((name) => sectionOf(view, name)?.querySelectorAll('a').includes(link));
  return [place, link.closest('[data-bbs-row]').dataset.threadId];
}

test('focus: after a row leaves, it stays in the section of the action, though the neighbour has rows in others', (t) => {
  globalThis.requestAnimationFrame ??= () => 0;
  globalThis.CSS ??= { escape: (text) => text };
  Object.assign(sdk.settings, { recentCollapsed: false, projectsCollapsed: false });
  sdk.rpc.prefs_get = answered({ ...DEFAULT_PREFS, expanded: ['p1'] });
  const at = (order) => ({ latestAttentionAt: NOW - order, updatedAt: NOW - order });
  // The neighbour f2 waits, so it has a row in all three sections.
  sdk.threads = [thread('f1', at(1)), unread('f2', at(2))];
  assert.deepEqual(archiveFrom(t, 'Недавние', 'f1'), ['Недавние', 'f2']);
  // The last row of «Ждут тебя»: the next one on the screen is f2 in «Недавние».
  sdk.threads = [unread('f2', at(1)), unread('f3', at(2))];
  assert.deepEqual(archiveFrom(t, 'Ждут тебя', 'f3'), ['Ждут тебя', 'f2']);
  // The child of an archived parent becomes a root: its row is a new element.
  toggleChildren('f4');
  sdk.threads = [thread('f4', at(1)), unread('f5', { ...at(2), parentThreadId: 'f4' })];
  assert.deepEqual(archiveFrom(t, 'Проекты', 'f4'), ['Проекты', 'f5']);
  // Nothing of the neighbour in «Недавние» (past its cap): the row below, not the one at the top.
  sdk.settings.recentVisible = 1;
  sdk.threads = [thread('f6', at(1)), thread('f7', at(2)), unread('f8', { ...at(3), updatedAt: NOW })];
  assert.deepEqual(archiveFrom(t, 'Недавние', 'f6'), ['Проекты', 'f8']);
});

/** The header of project p1: highlighted, bold and named current together, or none of these. */
function highlighted(view) {
  const button = view.document.querySelectorAll('button').find((node) => node.attributes.has('aria-expanded') && node.html.includes('>atlas<'));
  const marks = [button.attributes.get('aria-current') === 'true', button.html.includes('font-semibold'), button.parentNode.attributes.get('class').includes('bbs-project-current')];
  assert.equal(new Set(marks).size, 1);
  return marks[0];
}

test('SidebarList: the project of the open thread stays highlighted when the filter hides the thread', async () => {
  sdk.settings.projectsCollapsed = false;
  sdk.projects = [{ id: 'p1', name: 'atlas' }, { id: 'p2', name: 'borealis' }];
  sdk.threads = [thread('g1'), thread('g2'), thread('g3', { projectId: 'p2' })];
  const view = screen(SidebarList, props('g1'));
  const filter = async (text) => {
    view.type(DICTS.ru.filterLabel, text);
    await change(() => new Promise((resolve) => setTimeout(resolve, 200)));
  };
  await filter('Title g2');
  assert.ok(!rowIds(view.html()).includes('g1') && rowIds(view.html()).includes('g2'));
  assert.equal(highlighted(view), true);
  for (const id of ['g3', null, 'unknown']) {
    view.show(props(id));
    assert.equal(highlighted(view), false, String(id));
  }
  sdk.threads = [thread('g1', { isArchived: true }), thread('g2')];
  view.show(props('g1'));
  assert.equal(highlighted(view), false);
});

test('SidebarList: a machine tab that hides the open thread keeps the highlight, without the single row; the setting turns both off', () => {
  sdk.settings.projectsCollapsed = false;
  const on = (id) => ({ host: { id, name: id } });
  sdk.threads = [thread('m1', on('home')), thread('m2', on('studio'))];
  const view = screen(SidebarList, props('m1'));
  assert.deepEqual([rowIds(view.html()), highlighted(view)], [['m1'], true]);
  change(() => setHostScope('studio'));
  assert.deepEqual([rowIds(view.html()), highlighted(view)], [[], true]);
  sdk.settings.highlightCurrentProject = false;
  view.show(props('m1'));
  assert.deepEqual([rowIds(view.html()), highlighted(view)], [[], false]);
  change(() => setHostScope(null));
  assert.deepEqual([rowIds(view.html()), highlighted(view)], [[], false]);
});

test('SidebarList: the open project and the open thread are highlighted by two independent settings', () => {
  sdk.settings.projectsCollapsed = false;
  sdk.rpc.prefs_get = answered({ ...DEFAULT_PREFS, expanded: ['p1'] });
  sdk.projects = [{ id: 'p1', name: 'One' }];
  sdk.threads = [thread('m1')];
  const view = screen(SidebarList, props('m1'));
  // [the project header is tinted, the thread row is tinted, the thread row is grey]
  const seen = (project, open) => {
    Object.assign(sdk.settings, { highlightCurrentProject: project, highlightCurrentThread: open });
    view.show(props('m1'));
    const classes = [...view.html().matchAll(/class="([^"]*)"/g)].flatMap((match) => match[1].split(' '));
    return ['bbs-project-current', 'bbs-thread-current', 'bg-sidebar-accent/70'].map((name) => classes.includes(name));
  };
  assert.deepEqual(seen(undefined, undefined), [true, true, false]); // both are on by default
  assert.deepEqual(seen(false, true), [false, true, false]);
  assert.deepEqual(seen(true, false), [true, false, true]);
  assert.deepEqual(seen(false, false), [false, false, true]);
});

test('SidebarList: the stripe and the thread strength follow their settings at once', () => {
  sdk.settings.projectsCollapsed = false;
  sdk.rpc.prefs_get = answered({ ...DEFAULT_PREFS, expanded: ['p1'] });
  sdk.projects = [{ id: 'p1', name: 'One' }];
  sdk.threads = [thread('m1')];
  const view = screen(SidebarList, props('m1'));
  const row = () => /class="([^"]*bbs-thread-current[^"]*)"/.exec(view.html())[1].includes('bbs-thread-stripe');
  const strengths = () => /data-highlight="(\w+)" data-thread-highlight="(\w+)"/.exec(view.html()).slice(1);
  assert.deepEqual([row(), strengths()], [true, ['normal', 'normal']]);
  Object.assign(sdk.settings, { highlightStripe: false, threadHighlightStrength: 'strong' });
  view.show(props('m1'));
  assert.deepEqual([row(), strengths()], [false, ['normal', 'strong']]);
});

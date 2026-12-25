// What the commands, the thread menu and the list do with live data: failed writes, background tasks, a list opened again.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PREFS } from '../lib/model.ts';
import { answered, failed, load, mount, render, resetSdk, rowIds, sdk, textOf } from './helpers/render.mjs';

// Like `load`: a static import would bring React in before the helper prepares it.
const { toast } = await import('sonner');
const { CommandHost, registerCommands } = await load('components/command-host.tsx');
const { SidebarList } = await load('components/sidebar-list.tsx');
const { useHosts } = await load('hooks/useHosts.ts');
const { usePrefs } = await load('hooks/usePrefs.ts');
const { registerThreadActions } = await load('lib/thread-actions.ts');
const { undoStore } = await load('lib/undo-store.ts');

const NOW = Date.now();
const thread = (id, over = {}) => ({
  id, projectId: 'p1', parentThreadId: null, displayTitle: `Title ${id}`, latestAttentionAt: NOW, queuedWork: 'none', href: `#/${id}`,
  status: 'idle', hasPendingInteraction: false, indicator: 'none', activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 0 },
  isUnread: false, isArchived: false, host: null, createdAt: NOW, updatedAt: NOW, ...over,
});
const settled = () => new Promise((resolve) => setImmediate(resolve));

const commands = new Map();
const menu = new Map();
registerCommands({ commands: { register: (command) => commands.set(command.id, command) } });
registerThreadActions({ slots: { experimental_threadAction: (action) => menu.set(action.id, action) } });

/** The item bb would show in the thread's menu; null when the plugin offers none. */
function menuItem(id, threadId) {
  const action = menu.get(id);
  let data;
  render(() => {
    data = action.useData({ threadIds: [threadId] });
    return null;
  });
  return action.item({ thread: { id: threadId, projectId: 'p1', archivedAt: null }, data });
}

let unmount = () => {};
beforeEach(() => {
  resetSdk();
  globalThis.window = new EventTarget();
  sdk.projects = [{ id: 'p1', name: 'atlas' }];
  sdk.threads = [thread('t1', { isUnread: true })];
  sdk.rpc.prefs_get = answered(DEFAULT_PREFS);
});
afterEach(() => {
  unmount();
  unmount = () => {};
  undoStore.dismiss(); // its timer would keep the process alive
  delete globalThis.window;
});

/** Texts of the toasts shown while `act` runs. */
async function toastsDuring(act) {
  const before = toast.getHistory().length;
  act();
  await settled();
  return toast.getHistory().slice(before).map((entry) => entry.title);
}

test('a rejected mark shows one toast after a command and after a menu item, and none from the list itself', async () => {
  sdk.mutations.prefs_patch = () => Promise.reject(new Error('disk full'));
  unmount = mount(CommandHost);
  assert.deepEqual(await toastsDuring(() => commands.get('postpone-current').run({ threadId: 't1' })), ['Не получилось: disk full']);
  assert.deepEqual(await toastsDuring(() => menuItem('postpone', 't1').run()), ['Не получилось: disk full']);
  // The list shows `error` in its own line.
  let own;
  render(() => {
    own = usePrefs();
    return null;
  });
  assert.deepEqual(await toastsDuring(() => own.update((prefs) => ({ ...prefs, pinned: ['p1'] }))), []);
});

test('marks that did not load show no toast', async () => {
  sdk.rpc.prefs_get = failed('unreachable');
  assert.deepEqual(await toastsDuring(() => {
    unmount = mount(CommandHost);
    menuItem('postpone', 't1');
  }), []);
});

test('a background task keeps a thread out of «Закрыть» and of the next waiting one, in commands and in the menu', () => {
  unmount = mount(CommandHost);
  assert.equal(commands.get('close-current').isAvailable({ threadId: 't1' }), true);
  assert.equal(commands.get('next-waiting').isAvailable({ threadId: null }), true);
  assert.equal(menuItem('close', 't1').label, 'Закрыть');
  unmount();
  sdk.rpc.background_get = answered({ t1: { tasks: 1, servers: 0 } });
  unmount = mount(CommandHost);
  assert.equal(commands.get('close-current').isAvailable({ threadId: 't1' }), false);
  assert.equal(commands.get('next-waiting').isAvailable({ threadId: null }), false);
  assert.equal(menuItem('close', 't1'), null);
});

test('a list opened again shows its rows at once and still asks the machines', async () => {
  const list = () => render(SidebarList, { activeThreadId: null, activeProjectId: null, isCompactViewport: true, onNavigate() {}, searchQuery: '' });
  const Machines = () => {
    useHosts();
    return null;
  };
  let asked = 0;
  sdk.hosts = async () => {
    asked += 1;
    return [{ id: 'home', name: 'Home', status: 'connected', lastSeenAt: null }];
  };
  sdk.config = async () => ({ primaryHostId: 'home' });
  assert.match(textOf(list()), /Загрузка…$/);
  unmount = mount(Machines);
  await settled();
  unmount();
  assert.deepEqual([...new Set(rowIds(list()))], ['t1']);
  unmount = mount(Machines);
  assert.equal(asked, 2);
});

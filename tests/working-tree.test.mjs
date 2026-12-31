// «Работают» and «Ждут тебя» as trees: threads under their parent, in the model and in the mounted list.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PREFS, inboxSections } from '../lib/model.ts';
import { answered, load, mount, resetSdk, rowIds, sdk, textOf } from './helpers/render.mjs';

const { SidebarList } = await load('components/sidebar-list.tsx');
const { useHosts } = await load('hooks/useHosts.ts');
const { setHostScope } = await load('lib/view-store.ts');
const { DICTS } = await load('lib/i18n.ts');
const { change, live } = await import('./helpers/live.mjs');

const NOW = Date.now();
const thread = (id, parentThreadId = null, over = {}) => ({
  id, projectId: 'p1', parentThreadId, displayTitle: `Title ${id}`, latestAttentionAt: NOW, queuedWork: 'none', href: `#/${id}`,
  status: 'idle', hasPendingInteraction: false, indicator: 'none', activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 0 },
  isUnread: false, isArchived: false, host: null, createdAt: NOW, updatedAt: NOW, ...over,
});
const busy = (id, parentThreadId, over) => thread(id, parentThreadId, { status: 'active', ...over });
const projects = [{ id: 'p1', name: 'atlas' }, { id: 'p2', name: 'borealis' }];

/** «parent(child child)»; a parent that does not work is in brackets. */
const shape = (nodes) => nodes.map((node) => {
  const name = node.state === 'working' ? node.thread.id : `[${node.thread.id}]`;
  return node.children.length === 0 ? name : `${name}(${shape(node.children)})`;
}).join(' ');
const tree = (threads, filter = '') => {
  const sections = inboxSections(threads, projects, DEFAULT_PREFS, filter, new Set(), NOW);
  return `${shape(sections.workingTree)} #${sections.working.length}`;
};

test('working tree: every parent stands once, the count is of working threads', () => {
  assert.equal(tree([busy('a'), busy('b')]), 'a b #2');
  assert.equal(tree([thread('p'), busy('a', 'p'), busy('b', 'p')]), '[p](a b) #2');
  assert.equal(tree([busy('p'), busy('a', 'p'), thread('idle', 'p')]), 'p(a) #2');
  assert.equal(tree([thread('g'), thread('p', 'g'), busy('a', 'p'), busy('b', 'g')]), '[g]([p](a) b) #2');
  assert.equal(tree([busy('g'), thread('p', 'g'), busy('a', 'p')]), 'g([p](a)) #2');
  assert.equal(tree([thread('p')]), ' #0');
});

test('working tree: a group stands where its latest working thread would', () => {
  const at = (n) => ({ updatedAt: NOW - n });
  assert.equal(tree([thread('p'), busy('old', 'p', at(9)), busy('mid', null, at(5)), busy('new', 'p', at(1))]), '[p](new old) mid #3');
  assert.equal(tree([busy('p', null, at(9)), busy('mid', null, at(5)), busy('new', 'p', at(1))]), 'p(new) mid #3');
});

test('working tree: without its parent on the list a thread is a plain row; loops end', () => {
  assert.equal(tree([busy('a', 'gone')]), 'a #1');
  assert.equal(tree([thread('p', null, { isArchived: true }), busy('a', 'p')]), 'a #1');
  assert.equal(tree([thread('p'), busy('a', 'p')], 'title a'), 'a #1'); // the parent does not pass the filter
  assert.equal(tree([busy('a', 'a')]), 'a #1');
  assert.equal(tree([busy('a', 'b'), busy('b', 'a')]), 'a b #2');
  assert.equal(tree([busy('a', 'b'), thread('b', 'c'), thread('c', 'b')]), '[b](a) #1');
});

let cleanups = [];
beforeEach(async () => {
  resetSdk();
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'hidden' });
  sdk.projects = projects;
  sdk.rpc.prefs_get = answered({ ...DEFAULT_PREFS, hiddenSections: ['waiting', 'recent', 'projects'] });
  sdk.hosts = async () => ['home', 'studio'].map((id) => ({ id, name: id, status: 'connected', lastSeenAt: null }));
  sdk.config = async () => ({ primaryHostId: 'home' });
  const stop = mount(() => (useHosts(), null));
  await new Promise((resolve) => setImmediate(resolve));
  stop();
});
afterEach(async () => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
  await new Promise((resolve) => setImmediate(resolve));
  setHostScope(null);
  delete globalThis.window;
  delete globalThis.document;
});

const props = (activeThreadId) => ({ activeThreadId, activeProjectId: null, isCompactViewport: false, onNavigate() {}, searchQuery: '' });
function list(threads, activeThreadId = null) {
  sdk.threads = threads;
  const view = live(SidebarList, props(activeThreadId));
  cleanups.push(view.unmount);
  const group = (id) => view.document.querySelector(`[data-bbs-group="${id}"]`);
  /** The header button of a parent that does not work; a working one begins with its row. */
  const header = (id) => [group(id)?.firstChild].find((node) => node?.nodeName === 'button');
  const fold = (id) => group(id).querySelector('button[aria-expanded]');
  const filter = async (text) => {
    view.type(DICTS.ru.filterLabel, text);
    await change(() => new Promise((resolve) => setTimeout(resolve, 200)));
  };
  return { ...view, rows: () => rowIds(view.html()), group, header, fold, filter };
}

test('list: a parent that does not work is a header that folds its group; it is not a row', () => {
  const view = list([thread('p1'), busy('a1', 'p1'), busy('b1', 'p1'), busy('c1')]);
  assert.deepEqual(view.rows(), ['a1', 'b1', 'c1']);
  assert.ok(textOf(view.html()).includes('Работают · 3'));
  assert.equal(view.header('p1').attributes.get('aria-expanded'), 'true');
  assert.ok(view.header('p1').querySelector('svg'));
  view.press(view.header('p1'));
  assert.deepEqual(view.rows(), ['c1']);
  assert.equal(view.header('p1').attributes.get('aria-expanded'), 'false');
  assert.ok(textOf(view.html()).includes('Работают · 3'));
  view.press(view.header('p1'));
  assert.deepEqual(view.rows(), ['a1', 'b1', 'c1']);
});

test('list: a working parent is a normal row with a link and actions; its children fold under it', () => {
  const view = list([busy('p2'), busy('a2', 'p2')]);
  assert.deepEqual(view.rows(), ['p2', 'a2']);
  assert.equal(view.header('p2'), undefined);
  const row = view.document.querySelector('[data-thread-id="p2"]');
  assert.equal(row.querySelector('a').attributes.get('href'), '#/p2');
  assert.ok(row.querySelector('button[aria-label="В архив"]'));
  assert.match(row.html, /bbs-s-working/);
  view.press(view.fold('p2'));
  assert.deepEqual(view.rows(), ['p2']);
  view.press(view.fold('p2'));
  assert.deepEqual(view.rows(), ['p2', 'a2']);
});

test('list: «Ещё N» counts rows inside groups, and the open thread past the limit shows under its own parent', () => {
  Object.assign(sdk.settings, { workingVisible: 2, waitingVisible: 50, sectionVisible: 50 });
  const at = (n) => ({ updatedAt: NOW - n });
  const threads = [thread('p3'), ...[1, 2, 3].map((n) => busy(`a3${n}`, 'p3', at(n))), thread('q3'), busy('b3', 'q3', at(8)), busy('c3', 'q3', at(9))];
  const view = list(threads);
  assert.deepEqual(view.rows(), ['a31', 'a32']);
  assert.equal(view.header('q3'), undefined); // no header over nothing
  assert.ok(textOf(view.html()).endsWith('Ещё 3'));
  view.show(props('c3'));
  assert.deepEqual(view.rows(), ['a31', 'a32', 'c3']);
  assert.ok(view.group('q3').querySelector('[data-thread-id="c3"]'));
  assert.ok(textOf(view.html()).endsWith('Ещё 2'));
  // A folded group is one row: its threads do not use up the limit.
  view.press(view.header('p3'));
  assert.deepEqual(view.rows(), ['b3', 'c3']);
  view.press(view.header('p3'));
  view.click('Ещё 2');
  assert.deepEqual(view.rows(), ['a31', 'a32', 'a33', 'b3', 'c3']);
});

test('list: opening a thread unfolds its group; the filter shows matches of a folded one', async () => {
  const view = list([thread('p4'), busy('a4', 'p4'), busy('b4', 'p4')]);
  view.press(view.header('p4'));
  assert.deepEqual(view.rows(), []);
  await view.filter('atlas'); // the project: parent and children all match
  assert.deepEqual(view.rows(), ['a4', 'b4']);
  await view.filter('title b4');
  assert.deepEqual(view.rows(), ['b4']);
  await view.filter('');
  assert.deepEqual(view.rows(), []);
  view.show(props('a4'));
  assert.deepEqual(view.rows(), ['a4', 'b4']);
  assert.match(view.document.querySelector('[data-thread-id="a4"]').attributes.get('class'), /bbs-thread-current/);
});

test('list: a machine tab keeps the threads of that machine; a parent elsewhere is no header', () => {
  const on = (id) => ({ host: { id, name: id } });
  const view = list([thread('p5', null, on('home')), busy('a5', 'p5', on('studio')), busy('b5', 'p5', on('home'))]);
  assert.deepEqual(view.rows(), ['a5', 'b5']);
  change(() => setHostScope('studio'));
  assert.deepEqual(view.rows(), ['a5']);
  assert.equal(view.header('p5'), undefined);
  change(() => setHostScope('home'));
  assert.deepEqual(view.rows(), ['b5']);
  assert.ok(view.header('p5'));
});

const ask = (id, parentThreadId, over) => thread(id, parentThreadId, { status: 'active', hasPendingInteraction: true, ...over });
const fail = (id, parentThreadId, over) => thread(id, parentThreadId, { status: 'error', ...over });
const fresh = (id, parentThreadId, over) => thread(id, parentThreadId, { isUnread: true, ...over });
const waitingShape = (threads, prefs = {}) => {
  const sections = inboxSections(threads, projects, { ...DEFAULT_PREFS, ...prefs }, '', new Set(), NOW);
  const name = (node) => `${node.state}:${node.thread.id}${node.children.length === 0 ? '' : `(${node.children.map(name).join(' ')})`}`;
  return `${sections.waitingTree.map(name).join(' ')} #${sections.waiting.length}`;
};

test('waiting tree: children of every waiting state stand under their parent, most urgent first; the count is of waiting threads', () => {
  const later = { postponed: { late: { at: NOW, until: null } } };
  assert.equal(
    waitingShape([thread('p'), thread('late', 'p'), fresh('new', 'p'), fail('err', 'p'), ask('q', 'p'), thread('done', 'p'), busy('run', 'p')], later),
    'done:p(needs:q failed:err unread:new postponed:late) #4',
  );
  assert.equal(waitingShape([fresh('p'), fresh('a', 'p')]), 'unread:p(unread:a) #2');
  assert.equal(waitingShape([busy('p'), fresh('a', 'p')]), 'working:p(unread:a) #1');
  // A group stands where its most urgent thread would.
  assert.equal(waitingShape([thread('p'), fresh('a', 'p'), ask('b', 'p'), fail('solo')]), 'done:p(needs:b unread:a) failed:solo #3');
});

const waitingPrefs = (over) => { sdk.rpc.prefs_get = answered({ ...DEFAULT_PREFS, hiddenSections: ['recent', 'projects'], ...over }); };

test('waiting list: children under a muted parent that folds; a waiting parent is a row with a link', () => {
  waitingPrefs();
  const view = list([thread('w1'), fresh('wa', 'w1'), ask('wb', 'w1'), fresh('w2'), fresh('wc', 'w2'), fresh('wd')]);
  assert.deepEqual(view.rows(), ['wb', 'wa', 'w2', 'wc', 'wd']);
  assert.ok(textOf(view.html()).includes('Ждут тебя · 5'));
  assert.equal(view.header('w2'), undefined);
  assert.equal(view.document.querySelector('[data-thread-id="w2"]').querySelector('a').attributes.get('href'), '#/w2');
  assert.ok(view.group('w1').querySelector('[data-thread-id="wa"]').querySelector('button[aria-label="Закрыть"]'));
  view.press(view.header('w1'));
  assert.deepEqual(view.rows(), ['w2', 'wc', 'wd']);
  assert.ok(textOf(view.html()).includes('Ждут тебя · 5'));
  view.press(view.header('w1'));
  view.press(view.fold('w2'));
  assert.deepEqual(view.rows(), ['wb', 'wa', 'w2', 'wd']);
});

test('waiting list: the limit takes the most urgent rows first, so a question never hides behind unread threads of a group', () => {
  waitingPrefs();
  Object.assign(sdk.settings, { waitingVisible: 3, workingVisible: 50, sectionVisible: 50 });
  const view = list([thread('u1'), ask('ua', 'u1'), ...[1, 2, 3, 4].map((n) => fresh(`un${n}`, 'u1', { updatedAt: NOW - n })), fresh('u2'), fail('ub', 'u2')]);
  assert.deepEqual(view.rows(), ['ua', 'u2', 'ub']); // `u2` waits less than `un1`, but its child failed
  assert.ok(textOf(view.html()).endsWith('Ещё 4'));
  view.show(props('un4'));
  assert.deepEqual(view.rows(), ['ua', 'un4', 'u2', 'ub']);
  view.show(props(null));
  view.click('Ещё 4');
  assert.deepEqual(view.rows(), ['ua', 'un1', 'un2', 'un3', 'un4', 'u2', 'ub']);
});

test('«Ждут тебя» and «Работают» stop each at its own limit, 10 by default; the limit of the other sections does not touch them', () => {
  waitingPrefs();
  const many = (make, prefix) => Array.from({ length: 12 }, (_, i) => make(`${prefix}${i}`, null, { updatedAt: NOW - i }));
  const threads = [...many(fresh, 'lw'), ...many(busy, 'lr')];
  const count = (view, prefix) => view.rows().filter((id) => id.startsWith(prefix)).length;
  const byDefault = list(threads);
  assert.deepEqual([count(byDefault, 'lw'), count(byDefault, 'lr')], [10, 10]);
  sdk.settings.sectionVisible = 1; // the other sections only
  const other = list(threads);
  assert.deepEqual([count(other, 'lw'), count(other, 'lr')], [10, 10]);
  sdk.settings.waitingVisible = 4;
  const waiting = list(threads);
  assert.deepEqual([count(waiting, 'lw'), count(waiting, 'lr')], [4, 10]);
  sdk.settings.workingVisible = 7;
  const both = list(threads);
  assert.deepEqual([count(both, 'lw'), count(both, 'lr')], [4, 7]);
});

test('waiting and working lists fold the same parent apart; opening a thread unfolds both', () => {
  waitingPrefs();
  const view = list([thread('x1'), fresh('xa', 'x1'), busy('xb', 'x1')]);
  view.press(view.header('x1')); // the first group on the list, in «Ждут тебя»
  assert.deepEqual(view.rows(), ['xb']);
  view.show(props('xa'));
  assert.deepEqual(view.rows(), ['xa', 'xb']);
});

test('waiting list: the open child that reading made done stays under its parent', () => {
  waitingPrefs();
  const view = list([thread('k1'), fresh('ka', 'k1'), thread('k2')]);
  view.show(props('ka'));
  sdk.threads = [thread('k1'), thread('ka', 'k1'), thread('k2')];
  view.show(props('ka'));
  assert.deepEqual(view.rows(), ['ka']);
  assert.ok(view.group('k1').querySelector('[data-thread-id="ka"]'));
  view.show(props('k2'));
  assert.deepEqual(view.rows(), []);
});

// What the components put on the screen: rows, buttons, accessible names. Clicks, focus and effects need a browser.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PREFS, applyOps, dropBefore, inboxSections, moveThread, projectChips, threadState, visibleSections } from '../lib/model.ts';
import { answered, buttonNames, buttons, createElement, failed, load, loading, render, resetSdk, rowIds, sdk, textOf } from './helpers/render.mjs';

const { CollapsibleSection } = await load('components/collapsible-section.tsx');
const { CappedRows, cappedRows } = await load('components/more-row.tsx');
const { Reorderable } = await load('components/reorderable.tsx');
const { ProjectGroup } = await load('components/project-group.tsx');
const { ArchivedRows, SidebarList } = await load('components/sidebar-list.tsx');
const { SettingsPage } = await load('components/settings-page.tsx');
const { PROVIDER_ICON_KEYS, PROVIDER_ICON_VARIANTS } = await load('lib/provider-icons.ts');
const { StyleOverlay } = await load('components/style-overlay.tsx');
const { ThreadRow, ThreadRowLayout, TreeRow } = await load('components/thread-row.tsx');
const { usePeer } = await load('hooks/usePeer.ts');
const { requestStyle } = await load('lib/style-store.ts');
const { toggleChildren } = await load('lib/view-store.ts');
const { toast } = await import('sonner');
const { live } = await import('./helpers/live.mjs');

beforeEach(resetSdk);

const NOW = 1_800_000_000_000;
const noop = () => {};

const thread = (id, over = {}) => ({
  id, projectId: 'p1', parentThreadId: null, displayTitle: `Title ${id}`, latestAttentionAt: NOW, queuedWork: 'none', href: `#/${id}`,
  status: 'idle', hasPendingInteraction: false, indicator: 'none', activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 0 },
  isUnread: false, isArchived: false, host: null, createdAt: NOW, updatedAt: NOW, ...over,
});
const needs = { hasPendingInteraction: true };
const working = { status: 'active' };
const unread = { isUnread: true };
const postponed = { at: NOW, until: null };

const context = (over = {}) => ({
  now: NOW, activeThreadId: null, activeStripe: true, drafts: new Set(), targetOf: (id) => ({ id }), actions: {}, onNavigate: noop, openOnPeer: noop,
  hostsById: new Map(), primaryHostId: null, hostScope: null, compact: false, ...over,
});

/** A row in the state the list itself would give the thread. */
const row = (over, { mark, ctx } = {}) => {
  const item = thread('t1', over);
  return render(ThreadRow, { thread: item, state: threadState(item, mark, undefined, NOW), ctx: context(ctx) });
};

/** Classes of the button with this accessible name. */
const classesOf = (html, name) => {
  const tag = [...html.matchAll(/<button\b[^>]*>/g)].map(([text]) => text).find((text) => text.includes(`aria-label="${name}"`));
  return /\sclass="([^"]*)"/.exec(tag)[1].split(' ');
};

const project = { id: 'p1', name: 'atlas' };
const projectGroup = (...args) => render(ProjectGroup, groupProps(...args));
function groupProps(threads, over = {}, visible = undefined, prefs = DEFAULT_PREFS) {
  const [section] = inboxSections(threads, [project], prefs, '', new Set(), NOW, visible).projects;
  const { ctx = context() } = over;
  return {
    section, chip: projectChips([project], DEFAULT_PREFS).get('p1'), expanded: true, ctx,
    hasOpenThread: threads.some((item) => item.id === ctx.activeThreadId && item.projectId === project.id),
    onToggleExpanded: noop, onNewThread: noop, onTogglePinned: noop, onStyle: noop, onMoveThread: noop, onToggleHidden: noop, ...over,
  };
}
const headerOf = (html) => buttons(html).find((button) => button.name.startsWith('atlas'));

const sidebar = () => render(SidebarList, { activeThreadId: null, activeProjectId: null, isCompactViewport: false, onNavigate: noop, searchQuery: '' });

// Static markup runs no effects, so `useHosts` never answers and the full list is out of reach here; its parts are tested below.
test('SidebarList shows «Загрузка…» and no list while the machines have not answered', () => {
  sdk.projects = [project];
  sdk.threads = [thread('t1', needs)];
  sdk.rpc.prefs_get = answered(DEFAULT_PREFS);
  const html = sidebar();
  assert.match(html, /role="status"/);
  assert.match(textOf(html), /Загрузка…$/);
  assert.deepEqual(rowIds(html), []);
  assert.deepEqual(buttonNames(html), []);
});

test('a failed request ends the loading: usePeer says so, SidebarList names the reason', () => {
  const Probe = () => String(usePeer().loading);
  sdk.rpc.peer_get = loading;
  assert.equal(render(Probe), 'true');
  sdk.rpc.peer_get = failed('unreachable');
  assert.equal(render(Probe), 'false');
  sdk.rpc.prefs_get = failed('prefs are broken');
  const text = textOf(sidebar());
  assert.match(text, /prefs are broken$/);
  assert.doesNotMatch(text, /Загрузка/);
});

test('a row offers the buttons of its state; «Закрыть» only when nothing is asked or running', () => {
  assert.deepEqual(buttonNames(row(needs)), ['Позже', 'В архив', 'Ещё']);
  assert.deepEqual(buttonNames(row(working)), ['Позже', 'В архив', 'Ещё']);
  assert.deepEqual(buttonNames(row(unread)), ['Позже', 'Закрыть', 'В архив', 'Ещё']);
  assert.deepEqual(buttonNames(row(unread, { mark: postponed })), ['Снять «Позже»', 'Закрыть', 'В архив', 'Ещё']);
  assert.deepEqual(buttonNames(row(needs, { mark: postponed })), ['Снять «Позже»', 'В архив', 'Ещё']);
  assert.deepEqual(buttonNames(row({ isArchived: true })), ['Вернуть из архива']);
});

test('the stop button is there only for a running server of a live thread', () => {
  const stop = 'Остановить сервер';
  for (const compact of [false, true]) {
    const names = (over) => buttonNames(row(over, { ctx: { compact } }));
    assert.ok(names({ servers: 1 }).includes(stop));
    assert.ok(!names({}).includes(stop));
    assert.ok(!names({ servers: 0 }).includes(stop));
    assert.ok(!names({ servers: 1, isArchived: true }).includes(stop));
  }
});

test('touch layout: «Ещё» replaces the hover buttons', () => {
  for (const over of [needs, unread, { isArchived: true }]) {
    assert.deepEqual(buttonNames(row(over, { ctx: { compact: true } })), ['Ещё']);
  }
});

test('«Ещё» keeps the classes bb passes to the trigger next to its own', () => {
  for (const [compact, size] of [[false, 'size-6'], [true, 'size-8']]) {
    const classes = classesOf(row(needs, { ctx: { compact } }), 'Ещё');
    for (const name of ['select-none', 'rounded', size]) assert.ok(classes.includes(name), `compact ${compact}: ${name}`);
  }
});

test('a thread of the second laptop has no bb menu, neither «Ещё» nor right-click', () => {
  assert.match(row(unread), /data-context-menu="t1"/);
  const ctx = { targetOf: () => undefined };
  const wide = row({ ...unread, peer: true }, { ctx });
  assert.deepEqual(buttonNames(wide), ['Позже', 'Закрыть', 'В архив']);
  assert.doesNotMatch(wide, /data-context-menu/);
});

/** A thread of the second laptop on a touch screen, with everything the right side can show: pencil, machine, date. */
const peerProps = (over, mark) => {
  const item = thread('t1', { updatedAt: NOW - 3 * 3_600_000, host: { id: 'h2', name: 'studio' }, peer: true, ...over });
  const hostsById = new Map(['h1', 'h2'].map((id) => [id, { id, name: id === 'h2' ? 'studio' : 'home', status: 'connected', lastSeenAt: NOW }]));
  return {
    thread: item, state: threadState(item, mark, undefined, NOW),
    ctx: context({ targetOf: () => undefined, compact: true, hostsById, primaryHostId: 'h1', drafts: new Set(['t1']) }),
  };
};

test('touch layout: a thread of the second laptop starts with a folded «Ещё» and the date', () => {
  for (const over of [unread, needs, { isArchived: true }]) {
    const html = render(ThreadRow, peerProps(over));
    assert.deepEqual(buttons(html), [{ name: 'Ещё', expanded: 'false' }]);
    assert.ok(classesOf(html, 'Ещё').includes('size-8'));
    assert.match(textOf(html), /studio3ч$/);
  }
  const html = render(ThreadRow, peerProps({ ...needs, servers: 1 }));
  assert.deepEqual(buttonNames(html), ['Остановить сервер', 'Ещё']);
  assert.match(html, /aria-label="Черновик"/);
  assert.doesNotMatch(html, /<a\b(?:(?!<\/a>).)*<button/s);
});

test('touch layout: the unfolded «Ещё» shows the actions in place of the pencil, machine and date', () => {
  const cases = [
    [unread, undefined, ['Позже', 'Закрыть', 'В архив', 'Ещё']],
    [{ ...needs, servers: 1 }, undefined, ['Остановить сервер', 'Позже', 'В архив', 'Ещё']],
    [unread, postponed, ['Снять «Позже»', 'Закрыть', 'В архив', 'Ещё']],
    [{ isArchived: true }, undefined, ['Вернуть из архива', 'Ещё']],
  ];
  for (const [over, mark, names] of cases) {
    const html = render(ThreadRowLayout, { ...peerProps(over, mark), actionsOpen: true, onActionsOpen: noop });
    assert.deepEqual(buttonNames(html), names);
    assert.equal(buttons(html).at(-1).expanded, 'true');
    for (const name of names) assert.ok(classesOf(html, name).includes('size-8'), name);
    assert.match(textOf(html), /Title t1/);
    assert.doesNotMatch(html, /studio|3ч|aria-label="Черновик"/);
  }
});

test('an unfolded state changes neither a row with the bb menu nor the wide layout', () => {
  for (const over of [{ targetOf: (id) => ({ id }) }, { compact: false }]) {
    const props = peerProps(unread);
    const html = (actionsOpen) => render(ThreadRowLayout, { ...props, ctx: { ...props.ctx, ...over }, actionsOpen, onActionsOpen: noop });
    assert.match(textOf(html(true)), /studio3ч$/);
    assert.equal(html(true), html(false));
  }
});

test('a rejected icon or colour shows a toast', async (t) => {
  sdk.projects = [project];
  sdk.rpc.prefs_get = answered(DEFAULT_PREFS);
  sdk.mutations.prefs_patch = () => Promise.reject(new Error('disk full'));
  requestStyle('p1');
  t.after(() => requestStyle(null));
  // The window draws in a portal, which static markup skips: take the callback its buttons call.
  let dialog;
  render(() => {
    dialog = StyleOverlay();
    return null;
  });
  const before = toast.getHistory().length;
  dialog.props.onChange({ color: '#123456' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(toast.getHistory().slice(before).map((entry) => entry.title), ['Не получилось: disk full']);
});

test('a screen reader hears the state after the title', () => {
  const spoken = (html) => /<span class="sr-only">(.*?)<\/span>/.exec(html)?.[1];
  assert.equal(spoken(row(needs)), ', Нужен ты');
  assert.equal(spoken(row({ status: 'error' })), ', Ошибка');
  assert.equal(spoken(row(working)), ', Работает');
  assert.equal(spoken(row(unread)), ', Завершён');
  assert.equal(spoken(row(needs, { mark: postponed })), ', Отложен');
  assert.equal(spoken(row({}, { ctx: { drafts: new Set(['t1']) } })), ', Черновик');
  assert.equal(spoken(row({})), undefined);
});

test('TreeRow shows child threads only while the parent is unfolded', (t) => {
  const node = { thread: thread('parent'), state: 'done', children: [{ thread: thread('child', needs), state: 'needs', children: [] }] };
  const tree = () => render(TreeRow, { node, ctx: context() });
  assert.deepEqual(rowIds(tree()), ['parent']);
  assert.deepEqual(buttons(tree())[0], { name: 'Развернуть дочерние', expanded: 'false' });
  toggleChildren('parent');
  t.after(() => toggleChildren('parent'));
  assert.deepEqual(rowIds(tree()), ['parent', 'child']);
  assert.deepEqual(buttons(tree())[0], { name: 'Свернуть дочерние', expanded: 'true' });
});

test('ProjectGroup renders rows and «Ещё N» only while expanded', () => {
  const threads = Array.from({ length: 8 }, (_, i) => thread(`t${i}`));
  const open = projectGroup(threads);
  assert.equal(headerOf(open).expanded, 'true');
  assert.equal(rowIds(open).length, 3);
  assert.equal(buttonNames(open).at(-1), 'Ещё 5');
  const closed = projectGroup(threads, { expanded: false });
  assert.equal(headerOf(closed).expanded, 'false');
  assert.deepEqual(rowIds(closed), []);
  assert.ok(!buttonNames(closed).includes('Ещё 5'));
  assert.ok(!buttonNames(projectGroup(threads.slice(0, 3))).some((name) => /^Ещё \d/.test(name)));
});

test('ProjectGroup shows the open thread right after the cap, counts the rest and never shows it twice', () => {
  const threads = Array.from({ length: 9 }, (_, i) => thread(`t${i}`, { updatedAt: NOW - i }));
  const group = (activeThreadId, over) => projectGroup(threads, { ctx: context({ activeThreadId }), ...over }, 5);
  assert.deepEqual(rowIds(group('t7')), ['t0', 't1', 't2', 't3', 't4', 't7']);
  assert.equal(buttonNames(group('t7')).at(-1), 'Ещё 3');
  for (const active of [null, 't2', 'elsewhere']) {
    assert.deepEqual(rowIds(group(active)), ['t0', 't1', 't2', 't3', 't4']);
    assert.equal(buttonNames(group(active)).at(-1), 'Ещё 4');
  }
  assert.deepEqual(rowIds(group('t7', { expanded: false })), ['t7']);
});

test('ProjectGroup shows the root whose nested child is open', () => {
  const threads = [
    ...Array.from({ length: 5 }, (_, i) => thread(`t${i}`, { updatedAt: NOW - i })),
    thread('kid', { parentThreadId: 't4' }), thread('grandkid', { parentThreadId: 'kid' }),
  ];
  assert.deepEqual(rowIds(projectGroup(threads, { ctx: context({ activeThreadId: 'grandkid' }) })), ['t0', 't1', 't2', 't4']);
});

/** The header row of the project: its classes, inline style and `aria-current`. */
const headerRow = (html) => {
  const [, attributes, button] = /<div([^>]*group\/project[^>]*)>(<button[^>]*>)/.exec(html);
  return { current: attributes.includes('bbs-project-current'), attributes, ariaCurrent: /aria-current="([^"]*)"/.exec(button)?.[1] };
};
const family = [
  ...Array.from({ length: 6 }, (_, i) => thread(`t${i}`, { updatedAt: NOW - i })),
  thread('kid', { parentThreadId: 't5' }), thread('grandkid', { parentThreadId: 'kid' }),
];
const collapsed = (activeThreadId, over) => projectGroup(family, { expanded: false, ctx: context({ activeThreadId }), ...over });

test('a collapsed project shows only the open thread, whether it stood in the first rows or behind the cap', () => {
  for (const active of ['t1', 't4']) {
    const html = collapsed(active);
    assert.deepEqual(rowIds(html), [active]);
    assert.equal(headerOf(html).expanded, 'false');
    assert.ok(!buttonNames(html).some((name) => name.startsWith('Ещё ')));
    assert.ok(buttonNames(html).includes('В архив'));
  }
});

test('a collapsed project shows a nested open thread without its parent, its children or their counter', (t) => {
  toggleChildren('kid');
  t.after(() => toggleChildren('kid'));
  for (const active of ['t5', 'kid', 'grandkid']) {
    const html = collapsed(active);
    assert.deepEqual(rowIds(html), [active]);
    assert.ok(!buttonNames(html).some((name) => /дочерние/.test(name)));
    assert.equal(textOf(html.slice(html.indexOf('data-bbs-row'))).includes(`Title ${active}сейчас`), true);
  }
});

test('the project of the open thread is highlighted in its colour and marked for screen readers, open or collapsed', () => {
  const chip = { icon: 'Folder', color: '#30a46c' };
  for (const expanded of [true, false]) for (const active of ['t1', 't4', 'grandkid']) {
    const header = headerRow(collapsed(active, { expanded, chip }));
    assert.equal(header.current, true);
    assert.match(header.attributes, /--bbs-project:#30a46c/);
    assert.equal(header.ariaCurrent, 'true');
  }
});

test('no open thread, or one of another project: no highlight, no row under the collapsed project', () => {
  for (const active of [null, 'elsewhere']) {
    assert.deepEqual(rowIds(collapsed(active)), []);
    for (const expanded of [true, false]) {
      const header = headerRow(collapsed(active, { expanded }));
      assert.deepEqual([header.current, header.ariaCurrent], [false, undefined]);
      assert.ok(!header.attributes.includes('--bbs-project'));
    }
  }
});

test('a click on the current project opens the usual list and the next one returns to the single row', (t) => {
  let expanded = false;
  const next = () => groupProps(family, { expanded, ctx: context({ activeThreadId: 't4' }), onToggleExpanded: () => { expanded = !expanded; } });
  const view = live(ProjectGroup, next());
  t.after(view.unmount);
  const toggle = () => { view.click('atlas8'); view.show(next()); return rowIds(view.html()); };
  assert.deepEqual(rowIds(view.html()), ['t4']);
  assert.deepEqual(toggle(), ['t0', 't1', 't2', 't4']);
  assert.deepEqual(toggle(), ['t4']);
});

test('the single row keeps the state the thread waits with', () => {
  const [section] = inboxSections(family, [project], DEFAULT_PREFS, '', new Set(), NOW, undefined, { id: 't4', state: 'unread' }).projects;
  const html = collapsed('t4', { section });
  assert.deepEqual(rowIds(html), ['t4']);
  assert.match(html, /bbs-s-unread/);
  assert.ok(buttonNames(html).includes('Закрыть'));
});

test('dragging the single row moves neither the thread nor the project around it', (t) => {
  const show = (expanded) => {
    const children = createElement(ProjectGroup, groupProps(family, { expanded, ctx: context({ activeThreadId: 't1' }) }));
    const view = live(Reorderable, { kind: 'project', group: 'regular', id: 'p1', ids: ['p1'], onMove: noop, children });
    t.after(view.unmount);
    return view;
  };
  assert.equal(show(true).startDrag('t1'), true);
  assert.equal(show(false).startDrag('t1'), false);
});

test('«Подсвечивать текущий проект» off: no highlight and no row under a collapsed project, at once; the open thread past the cap stays', (t) => {
  const props = (expanded) => groupProps(family, { expanded, ctx: context({ activeThreadId: 'grandkid' }) });
  const view = live(ProjectGroup, props(false));
  t.after(view.unmount);
  assert.deepEqual(rowIds(view.html()), ['grandkid']); // the setting is missing: on
  sdk.settings.highlightCurrentProject = false;
  for (const [expanded, rows] of [[false, []], [true, ['t0', 't1', 't2', 't5']]]) {
    view.show(props(expanded));
    assert.deepEqual(rowIds(view.html()), rows);
    const html = render(ProjectGroup, props(expanded));
    const header = headerRow(html);
    assert.deepEqual([header.current, header.ariaCurrent], [false, undefined]);
    assert.ok(!html.includes('font-semibold') && !html.includes('--bbs-project'));
  }
  sdk.settings.highlightCurrentProject = true;
  view.show(props(false));
  assert.deepEqual(rowIds(view.html()), ['grandkid']);
});

test('the settings page shows the switches of the current project and the open thread together, saves each and resets both', (t) => {
  const project = 'Подсвечивать текущий проект';
  const open = 'Подсвечивать открытый тред';
  const boxes = () => {
    const html = render(SettingsPage);
    const names = [...html.matchAll(/<(?:input|select)\b[^>]*aria-label="([^"]*)"/g)].map((match) => match[1]);
    assert.equal(names[names.indexOf(project) + 1], open);
    assert.ok(html.includes('Проект открытого треда получает фон цвета своей иконки. Если проект свёрнут, под ним виден открытый тред.'));
    return [project, open].map((label) => new RegExp(`<input[^>]*aria-label="${label}"[^>]*>`).exec(html)[0].includes('checked'));
  };
  assert.deepEqual(boxes(), [true, true]);
  const saved = [];
  sdk.mutations.settings_set = async (patch) => { saved.push(patch); };
  const view = live(SettingsPage, {});
  t.after(view.unmount);
  view.check(project, false);
  view.check(open, false);
  assert.deepEqual(saved, [{ highlightCurrentProject: false }, { highlightCurrentThread: false }]);
  sdk.settings.highlightCurrentProject = false;
  assert.deepEqual(boxes(), [false, true]);
  sdk.settings.highlightCurrentProject = true;
  sdk.settings.highlightCurrentThread = false;
  assert.deepEqual(boxes(), [true, false]);
  view.show({});
  view.click('Сбросить всё');
  assert.equal(saved[2].highlightCurrentProject, null);
  assert.equal(saved[2].highlightCurrentThread, null);
});

test('the settings page scrolls by itself and shows the whole icon catalog without a click', () => {
  const html = render(SettingsPage);
  // bb puts a nav panel into an `overflow-hidden` box: without a scroll of its own the page is cut at the bottom.
  assert.match(html, /^<div class="[^"]*\bh-full\b[^"]*\boverflow-y-auto\b/);
  assert.ok(!html.includes('<details'));
  for (const key of PROVIDER_ICON_KEYS) assert.ok(html.includes(`title="${key}"`), key);
});

test('the settings page names the default next to the range of every number, in both languages', () => {
  const hints = (language) => {
    sdk.settings = { language };
    return textOf(render(SettingsPage)).match(/\((?:от|from) \d[^)]*\)/g);
  };
  assert.deepEqual(hints('ru'), ['(от 2 до 40, по умолчанию 16)', '(от 2 до 40, по умолчанию 9)', '(от 0 до 50, по умолчанию 3)', '(от 1 до 200, по умолчанию 10)', '(от 1 до 200, по умолчанию 10)', '(от 1 до 200, по умолчанию 10)', '(от 1 до 200, по умолчанию 5)', '(от 1 до 200, по умолчанию 10)']);
  assert.deepEqual(hints('en'), ['(from 2 to 40, default 16)', '(from 2 to 40, default 9)', '(from 0 to 50, default 3)', '(from 1 to 200, default 10)', '(from 1 to 200, default 10)', '(from 1 to 200, default 10)', '(from 1 to 200, default 5)', '(from 1 to 200, default 10)']);
});

/** The settings page over stored prefs and settings: what it writes comes back, as in bb. */
function settingsPage(t, { prefs = {}, settings = {} } = {}) {
  const state = { prefs: { ...DEFAULT_PREFS, ...prefs }, saved: [] };
  sdk.settings = { language: 'ru', ...settings };
  sdk.rpc.prefs_get = answered(state.prefs);
  sdk.mutations.prefs_patch = async (ops) => {
    state.prefs = applyOps(state.prefs, ops);
    sdk.rpc.prefs_get = answered(state.prefs);
  };
  sdk.mutations.settings_set = async (patch) => { state.saved.push(patch); };
  const view = live(SettingsPage, {});
  t.after(view.unmount);
  const attributes = (tag, name) => new RegExp(`<${tag}\\b[^>]*aria-label="${name}"[^>]*>`).exec(view.html())?.[0];
  return { ...view, state, attributes };
}

test('settings, sections: arrows change the order, the edges are off, a box hides a section, Reset brings the default back', (t) => {
  const page = settingsPage(t);
  const order = () => [...page.html().matchAll(/aria-label="([^"]*): показывать"/g)].map((match) => match[1]);
  const start = ['Ждут тебя', 'Черновики', 'Работают', 'Серверы', 'Недавние', 'Проекты', 'Скрытые'];
  assert.deepEqual(order(), start);
  assert.match(page.attributes('button', 'Ждут тебя: выше'), /disabled/);
  assert.match(page.attributes('button', 'Скрытые: ниже'), /disabled/);
  page.click('Проекты: выше');
  page.show({});
  page.click('Проекты: выше');
  page.show({});
  assert.deepEqual(order(), ['Ждут тебя', 'Черновики', 'Работают', 'Проекты', 'Серверы', 'Недавние', 'Скрытые']);
  page.check('Серверы: показывать', false);
  page.show({});
  assert.deepEqual(page.state.prefs.hiddenSections, ['servers']);
  assert.deepEqual(visibleSections(page.state.prefs), ['waiting', 'drafts', 'working', 'projects', 'recent', 'hidden']);
  page.check('Работают: свёрнут по умолчанию', true);
  assert.deepEqual(page.state.saved, [{ workingCollapsed: true }]);
  page.press(page.document.querySelector('section[aria-label="Разделы"] button')); // the group's own «Сбросить»
  page.show({});
  assert.deepEqual(order(), start);
  assert.deepEqual(page.state.prefs, DEFAULT_PREFS);
  assert.equal(page.state.saved[1].recentCollapsed, null);
});

test('settings, finished child threads: a switch with a hint, saved, reset by itself and by «Сбросить всё»', (t) => {
  const label = 'Показывать закончившие дочерние треды';
  const page = settingsPage(t);
  const box = () => page.document.querySelector(`input[aria-label="${label}"]`);
  assert.equal(box().checked, true);
  page.check(label, false);
  assert.deepEqual(page.state.saved, [{ childThreadsUnread: false }]);
  sdk.settings = { language: 'ru', childThreadsUnread: false };
  page.show({});
  assert.equal(box().checked, false);
  page.click('Сбросить всё');
  assert.equal(page.state.saved[1].childThreadsUnread, null);
  // «Reset all» wakes up for this switch alone; `auto` is English here.
  const resetAll = () => /<button[^>]*>Reset all/.exec(render(SettingsPage))[0];
  sdk.settings = { language: 'auto' };
  assert.match(resetAll(), / disabled=/);
  sdk.settings = { language: 'auto', childThreadsUnread: false };
  assert.doesNotMatch(resetAll(), / disabled=/);
});

const PROJECT_LEVEL = 'Яркость подсветки проекта';
const THREAD_LEVEL = 'Яркость подсветки треда';
/** The project and the thread level a `.bbs-root` is drawn with. */
const levelsIn = (html) => /--bbs-project-level:(\d+);--bbs-thread-level:(\d+)/.exec(html).slice(1).map(Number);

test('settings, highlight sliders: a drag moves the number and the sample at once and saves once, on release', (t) => {
  const page = settingsPage(t);
  const text = () => textOf(page.html());
  assert.ok(text().includes(`${PROJECT_LEVEL}: 16%`) && text().includes(`${THREAD_LEVEL}: 9%`));
  assert.deepEqual(levelsIn(page.html()), [16, 9]);
  // Static markup shows `type` and `value`, which React's client renderer sets as properties.
  const markup = render(SettingsPage);
  for (const [name, value] of [[PROJECT_LEVEL, 16], [THREAD_LEVEL, 9]]) {
    const tag = new RegExp(`<input[^>]*aria-label="${name}"[^>]*>`).exec(markup)[0];
    for (const attribute of ['type="range"', 'min="2"', 'max="40"', 'step="1"', `value="${value}"`, `aria-valuetext="${value}%"`]) assert.ok(tag.includes(attribute), `${name}: ${attribute}`);
  }
  page.slide(THREAD_LEVEL, 11, 14, 16);
  assert.ok(text().includes(`${THREAD_LEVEL}: 16%`));
  assert.deepEqual(levelsIn(page.html()), [16, 16]);
  assert.deepEqual(page.state.saved, []);
  page.release(THREAD_LEVEL);
  assert.deepEqual(page.state.saved, [{ highlightThreadLevel: 16 }]);
  sdk.settings = { language: 'ru', highlightThreadLevel: 16 };
  page.show({});
  assert.deepEqual(levelsIn(page.html()), [16, 16]);
  // The sliders stay live while both highlights are off.
  sdk.settings = { language: 'ru', highlightCurrentProject: false, highlightCurrentThread: false };
  page.show({});
  assert.equal(page.document.querySelector('[inert] .bbs-project-current'), null);
  assert.equal(page.document.querySelector('[inert] .bbs-thread-current'), null);
  assert.ok(!page.document.querySelector(`input[aria-label="${PROJECT_LEVEL}"]`).attributes.has('disabled'));
});

test('settings, the sample: it is no `.bbs-root`, so styles meant for the sidebar list skip it, and it keeps the list colours', (t) => {
  const page = settingsPage(t);
  assert.ok(page.document.querySelector('[inert].bbs-root') === null, 'the sample carries .bbs-root');
  assert.ok(page.document.querySelector('[inert].bbs-preview'));
  const markup = render(SettingsPage);
  assert.match(markup, /^\.bbs-root, \.bbs-preview \{/m);
  assert.match(markup, /^\.dark \.bbs-root, \.bbs-root\.dark, \.dark \.bbs-preview \{/m);
});

test('settings, highlight sliders: − and + save one step each and stop at the ends; each slider has its own Reset', (t) => {
  const page = settingsPage(t, { settings: { highlightProjectLevel: 39, highlightThreadLevel: 3 } });
  page.click(`${PROJECT_LEVEL}: больше`);
  page.click(`${THREAD_LEVEL}: меньше`);
  assert.deepEqual(page.state.saved, [{ highlightProjectLevel: 40 }, { highlightThreadLevel: 2 }]);
  assert.deepEqual(levelsIn(page.html()), [40, 2]);
  const off = (name) => page.document.querySelector(`button[aria-label="${name}"]`).attributes.has('disabled');
  assert.deepEqual([`${PROJECT_LEVEL}: меньше`, `${PROJECT_LEVEL}: больше`, `${THREAD_LEVEL}: меньше`, `${THREAD_LEVEL}: больше`].map(off), [false, true, true, false]);
  sdk.settings = { language: 'ru', highlightProjectLevel: 40, highlightThreadLevel: 2 };
  page.show({});
  const reset = (name) => page.document.querySelector(`input[aria-label="${name}"]`).parentNode.parentNode.querySelector('button');
  page.press(reset(THREAD_LEVEL));
  assert.deepEqual(page.state.saved.at(-1), { highlightThreadLevel: null });
  sdk.settings = { language: 'ru', highlightProjectLevel: 40 };
  page.show({});
  assert.deepEqual(levelsIn(page.html()), [40, 9]);
  assert.ok(reset(THREAD_LEVEL).attributes.has('disabled') && !reset(PROJECT_LEVEL).attributes.has('disabled'));
});

test('settings, stripe: a switch after «Подсвечивать открытый тред», disabled without it; the sample loses the stripe and keeps the tint', (t) => {
  const label = 'Полоса слева у открытого треда';
  const page = settingsPage(t);
  const box = () => page.document.querySelector(`input[aria-label="${label}"]`);
  const names = [...page.html().matchAll(/<(?:input|select)\b[^>]*aria-label="([^"]*)"/g)].map((match) => match[1]);
  assert.equal(names[names.indexOf('Подсвечивать открытый тред') + 1], label);
  assert.deepEqual([box().checked, box().attributes.has('disabled')], [true, false]);
  page.check(label, false);
  assert.deepEqual(page.state.saved, [{ highlightStripe: false }]);
  sdk.settings = { language: 'ru', highlightStripe: false };
  page.show({});
  assert.equal(box().checked, false);
  assert.ok(page.document.querySelector('[inert] .bbs-thread-current'));
  assert.equal(page.document.querySelector('[inert] .bbs-thread-stripe'), null);
  page.press(box().closest('div').querySelector('button'));
  assert.deepEqual(page.state.saved[1], { highlightStripe: null });
  sdk.settings = { language: 'ru', highlightCurrentThread: false };
  page.show({});
  assert.deepEqual([box().checked, box().attributes.has('disabled')], [true, true]);
});

test('settings, «Сбросить всё» clears the stripe and both levels, and wakes up for each of them alone', (t) => {
  const page = settingsPage(t, { settings: { highlightStripe: false, highlightProjectLevel: 20, highlightThreadLevel: 20 } });
  page.click('Сбросить всё');
  assert.deepEqual(['highlightStripe', 'highlightProjectLevel', 'highlightThreadLevel'].map((key) => page.state.saved[0][key]), [null, null, null]);
  for (const changed of [{ highlightStripe: false }, { highlightProjectLevel: 17 }, { highlightThreadLevel: 10 }]) {
    sdk.settings = { language: 'auto', ...changed };
    assert.doesNotMatch(/<button[^>]*>Reset all/.exec(render(SettingsPage))[0], / disabled=/);
  }
});

test('styles: the project and the thread tint are one formula, each over its own level', () => {
  const css = render(SettingsPage);
  const formulas = (tint) => [...css.matchAll(new RegExp(`--bbs-${tint}(?:-hover)?: ([^;]+);`, 'g'))].map((match) => match[1]);
  const project = formulas('project-tint');
  assert.equal(project.length, 2);
  assert.ok(project[0].includes('var(--bbs-project-level)'));
  assert.deepEqual(formulas('thread-tint'), project.map((formula) => formula.replaceAll('project', 'thread')));
});

test('settings, − and +: quick clicks count up from the number on screen and stop at the range', (t) => {
  const page = settingsPage(t, { settings: { projectVisible: 48 } });
  const value = () => page.document.querySelector('input[aria-label="Тредов в открытом проекте"]').value;
  page.click('Тредов в открытом проекте: больше');
  page.click('Тредов в открытом проекте: больше'); // the first answer has not come yet
  assert.deepEqual(page.state.saved, [{ projectVisible: 49 }, { projectVisible: 50 }]);
  assert.match(page.attributes('button', 'Тредов в открытом проекте: больше'), /disabled/);
  sdk.settings = { language: 'ru', projectVisible: 50 };
  page.show({});
  assert.equal(value(), '50');
  page.type('Тредов в открытом проекте', 'abc');
  page.click('Тредов в открытом проекте: меньше'); // not a number: from the stored one
  assert.deepEqual(page.state.saved.at(-1), { projectVisible: 49 });
  sdk.settings = { language: 'ru', projectVisible: 0 };
  page.show({});
  page.type('Тредов в открытом проекте', '0');
  assert.match(page.attributes('button', 'Тредов в открытом проекте: меньше'), /disabled/);
});

test('settings, number fields: the phone keyboard shows «Done», not «Next», which jumps to the icon search far below', (t) => {
  const page = settingsPage(t);
  for (const label of ['Тредов в открытом проекте', 'Строк в «Ждут тебя»', 'Строк в «Работают»', 'Строк в остальных разделах', 'Строк в «Недавних»', 'Шаг «Ещё»']) {
    assert.match(page.attributes('input', label), /enterkeyhint="done"/i, label);
  }
  page.type('Шаг «Ещё»', '25');
  assert.equal(page.enter('Шаг «Ещё»'), true); // the keyboard closes
  assert.deepEqual(page.state.saved, [{ moreStep: 25 }]); // saved once
});

test('settings, list limits: «Ждут тебя», «Работают» and the rest are separate fields, each saved and reset alone and by «Сбросить всё»', (t) => {
  const page = settingsPage(t);
  const labels = () => [...page.document.querySelectorAll('input')].filter((input) => input.attributes.get('inputMode') === 'numeric').map((input) => input.attributes.get('aria-label'));
  assert.deepEqual(labels(), ['Тредов в открытом проекте', 'Строк в «Ждут тебя»', 'Строк в «Работают»', 'Строк в остальных разделах', 'Строк в «Недавних»', 'Шаг «Ещё»']);
  assert.ok(textOf(page.html()).includes('«Черновиках» и «Серверах»'));
  for (const [key, label] of [['waitingVisible', 'Строк в «Ждут тебя»'], ['workingVisible', 'Строк в «Работают»']]) {
    page.state.saved.length = 0;
    sdk.settings = { language: 'ru' };
    page.show({});
    const field = () => page.document.querySelector(`input[aria-label="${label}"]`);
    assert.equal(field().value, '10');
    page.type(label, '25');
    page.enter(label);
    assert.deepEqual(page.state.saved, [{ [key]: 25 }]);
    sdk.settings = { language: 'ru', [key]: 25 };
    page.show({});
    assert.equal(field().value, '25');
    page.press(field().parentNode.querySelector('button')); // the field's own «Сбросить»
    assert.deepEqual(page.state.saved.at(-1), { [key]: null });
    page.click('Сбросить всё');
    assert.equal(page.state.saved.at(-1)[key], null);
    // «Reset all» wakes up for this limit alone; `auto` is English here.
    sdk.settings = { language: 'auto', [key]: 25 };
    assert.doesNotMatch(/<button[^>]*>Reset all/.exec(render(SettingsPage))[0], / disabled=/);
  }
});

test('settings, provider icons: a pick from the catalog is stored, «Авто» clears it, «Сбросить всё» clears all', (t) => {
  sdk.providers = [{ id: 'codex', displayName: 'Codex' }, { id: 'mystery', displayName: 'Mystery' }];
  const page = settingsPage(t);
  page.click('Выбрать иконку: Mystery');
  page.click('deepseek-api');
  page.show({});
  assert.deepEqual(page.state.prefs.providerIcons, { mystery: 'deepseek-api' });
  for (const tag of ['вручную', 'бейдж API', 'ч/б по теме']) assert.ok(!page.html().includes(`>${tag}</span>`), tag);
  assert.equal(page.attributes('button', 'deepseek-api'), undefined); // the picker is closed again
  page.click('Выбрать иконку: Mystery');
  assert.match(page.attributes('button', 'deepseek-api'), /aria-pressed="true"/);
  page.click('Авто');
  page.show({});
  assert.deepEqual(page.state.prefs.providerIcons, {});
  page.click('Выбрать иконку: Codex');
  page.click('openai-api');
  page.show({});
  page.click('Проекты: выше');
  page.show({});
  page.click('Сбросить всё');
  assert.deepEqual(page.state.prefs, DEFAULT_PREFS);
  assert.equal(page.state.saved.at(-1).highlightProjectLevel, null);
});

test('settings, provider icons: the providers are listed by name, the source list stays as it was', (t) => {
  const providers = [{ id: 'z', displayName: 'opencode' }, { id: 'a', displayName: 'Codex' }, { id: 'm', displayName: 'Antigravity' }];
  sdk.providers = [...providers];
  const page = settingsPage(t);
  const names = [...page.html().matchAll(/aria-label="Выбрать иконку: ([^"]*)"/g)].map((match) => match[1]);
  assert.deepEqual(names, ['Antigravity', 'Codex', 'opencode']);
  assert.deepEqual(sdk.providers, providers);
});

/** The brand cells of the catalog (or of an open picker) on the screen: what stands in the first and in the second place. */
const brandCells = (page, scope) => [...page.document.querySelector(scope).querySelectorAll('[data-brand]')]
  .map((brand) => brand.childNodes.map((child) => child.attributes.get('title') ?? ''));

test('settings, icon catalog: columns without gaps, the API variant right under its brand; a pair never splits', (t) => {
  const page = settingsPage(t);
  const titles = () => [...page.html().matchAll(/<div class="[^"]*" title="([^"]*)"/g)].map((match) => match[1]);
  const scope = `section[aria-label="Все поддерживаемые иконки (${PROVIDER_ICON_VARIANTS.size})"]`;
  assert.deepEqual(titles(), [...PROVIDER_ICON_VARIANTS.keys()]);
  const cells = brandCells(page, scope);
  assert.deepEqual(cells.slice(0, 3), [['amp', 'amp-api'], ['antigravity'], ['aws', 'aws-api']]);
  // CSS columns: the page order runs down the first column, then the next one.
  const brand = page.document.querySelector(`${scope} [data-brand]`);
  assert.match(brand.attributes.get('class'), /\bbreak-inside-avoid\b/);
  assert.match(brand.parentNode.attributes.get('class'), /\bcolumns-2\b/);
  page.type('Найти иконку', 'Codex');
  assert.deepEqual(brandCells(page, scope), [['openai', 'openai-api']]);
  page.type('Найти иконку', 'claude api');
  assert.deepEqual(brandCells(page, scope), [['claude-api']]); // no empty place above it
  for (const query of ['ничего такого', '***']) {
    page.type('Найти иконку', query);
    assert.deepEqual(titles(), []);
    assert.ok(textOf(page.html()).includes('Ничего не найдено'));
  }
});

test('settings, icon picker: one brand per row, the API variant on the right, «Авто» in its own row', (t) => {
  sdk.providers = [{ id: 'mystery', displayName: 'Mystery' }];
  const page = settingsPage(t);
  page.click('Выбрать иконку: Mystery');
  const scope = 'section[aria-label="Иконки провайдеров"]';
  const rows = brandCells(page, scope);
  assert.deepEqual(rows.slice(0, 3), [['amp', 'amp-api'], ['antigravity', ''], ['aws', 'aws-api']]);
  assert.ok(rows.every((row) => row.length === 2));
  assert.match(page.document.querySelector(`${scope} [data-brand]`).attributes.get('class'), /\bgrid-cols-2\b/);
  const auto = [...page.document.querySelectorAll(`${scope} button`)].find((button) => button.html.endsWith('>Авто</button>'));
  assert.equal(auto.closest('[data-brand]'), null);
  assert.ok(!auto.parentNode.attributes.get('class').includes('grid-cols'));
  // The picker's own search field is the first one on the page.
  page.type('Найти иконку', 'claude api');
  assert.deepEqual(brandCells(page, scope), [['', 'claude-api']]);
  page.type('Найти иконку', 'клод');
  assert.deepEqual(brandCells(page, scope), []);
  assert.ok(textOf(page.document.querySelector(scope).html).includes('Ничего не найдено'));
  page.type('Найти иконку', 'grokbuild');
  page.click('grok');
  page.show({});
  assert.deepEqual(page.state.prefs.providerIcons, { mystery: 'grok' });
});

/** A project of t0..t8 with five rows and `active` open, on the screen; drops change its order as in the list. */
function dragging(t, active, over = () => ({})) {
  const threads = Array.from({ length: 9 }, (_, i) => thread(`t${i}`, { updatedAt: NOW - i, ...over(i) }));
  let prefs = DEFAULT_PREFS;
  const next = () => groupProps(threads, {
    ctx: context({ activeThreadId: active }),
    onMoveThread: (id, beforeId) => { prefs = moveThread(prefs, 'p1', next().section.rootIds, id, beforeId); },
  }, 5, prefs);
  const view = live(ProjectGroup, next());
  t.after(view.unmount);
  return {
    ...view,
    drop(...args) {
      view.drop(...args);
      view.show(next());
      return rowIds(view.html()).join(' ');
    },
  };
}

test('drag: both halves of the open row past the cap put the thread after the row above it', (t) => {
  for (const half of ['before', 'after']) {
    assert.equal(dragging(t, 't7').drop('t0', 't7', half), 't1 t2 t3 t4 t0 t7', half);
    assert.equal(dragging(t, 't7').drop('t4', 't7', half), 't0 t1 t2 t3 t4 t7', half);
    // t8 waits and follows t7 in the full order; t6 waits too and stands right above t7.
    assert.equal(dragging(t, 't7', (i) => ({ isUnread: i === 6 || i === 8 })).drop('t6', 't7', half), 't0 t1 t2 t8 t6 t7', half);
  }
});

test('drag: the open row past the cap moves onto an ordinary row, and past the rows «Ещё» revealed', (t) => {
  assert.equal(dragging(t, 't7').drop('t7', 't1', 'before'), 't0 t7 t1 t2 t3');
  assert.equal(dragging(t, 't7').drop('t7', 't4', 'after'), 't0 t1 t2 t3 t4 t7');
  sdk.settings.moreStep = 1;
  const more = dragging(t, 't7');
  more.click('Ещё 3');
  assert.equal(more.drop('t0', 't7', 'after'), 't1 t2 t3 t4 t5 t0 t7');
  assert.equal(more.drop('t1', 't5', 'before'), 't2 t3 t4 t1 t5 t0 t7');
});

test('drag: past the open row that follows the cap, or past the last revealed one, the thread stays on the screen', (t) => {
  for (const half of ['before', 'after']) assert.equal(dragging(t, 't5').drop('t1', 't5', half), 't0 t2 t3 t4 t1 t5', half);
  sdk.settings.moreStep = 1;
  const more = dragging(t, 't5');
  more.click('Ещё 3');
  assert.equal(more.drop('t1', 't6', 'after'), 't0 t2 t3 t4 t5 t1');
});

test('drag, every small project: a quiet thread stays on the screen; with nothing special around it is a plain reorder', () => {
  let checked = 0;
  let plain = 0;
  const check = ({ size, cap, extra, open, mask }) => {
    const threads = Array.from({ length: size }, (_, i) => thread(`t${i}`, { updatedAt: NOW - i, isUnread: (mask >> i & 1) === 1 }));
    const show = (items, limit) => cappedRows(items, limit, extra, (node) => node.thread.id === `t${open}`);
    const at = (prefs) => {
      const section = inboxSections(threads, [project], prefs, '', new Set(), NOW, cap).projects[0];
      return { section, shown: show([...section.rows, ...section.hidden], section.rows.length).rows.map((node) => node.thread.id) };
    };
    const { section, shown } = at(DEFAULT_PREFS);
    for (const moved of shown.filter((id) => (mask >> Number(id.slice(1)) & 1) === 0)) {
      for (const target of shown.filter((id) => id !== moved)) {
        for (const half of ['before', 'after']) {
          const prefs = moveThread(DEFAULT_PREFS, 'p1', section.rootIds, moved, dropBefore(section, show, new Set(), moved, target, half));
          const next = at(prefs);
          const label = JSON.stringify({ size, cap, extra, open, mask, moved, target, half, shown, next: next.shown });
          assert.ok(next.shown.includes(moved), label);
          checked += 1;
          if (open !== null || mask !== 0 || target === shown.at(-1)) continue;
          const rest = section.rootIds.filter((id) => id !== moved);
          rest.splice(rest.indexOf(target) + (half === 'after' ? 1 : 0), 0, moved);
          assert.deepEqual(next.section.rootIds, rest, label);
          plain += 1;
        }
      }
    }
  };
  // Everything up to 4 roots; of 5 to 7 roots a fixed pseudo-random sample.
  for (let size = 2; size <= 4; size += 1) {
    for (let cap = 0; cap <= size; cap += 1) {
      for (let extra = 0; extra <= size; extra += 1) {
        for (let open = -1; open < size; open += 1) {
          for (let mask = 0; mask < 1 << size; mask += 1) check({ size, cap, extra, open: open < 0 ? null : open, mask });
        }
      }
    }
  }
  let seed = 1;
  const random = (limit) => {
    seed = (seed * 48271) % 2147483647;
    return seed % limit;
  };
  for (let n = 0; n < 1500; n += 1) {
    const size = 5 + random(3);
    const open = random(size + 1);
    check({ size, cap: random(size + 1), extra: random(4), open: open === size ? null : open, mask: random(3) === 0 ? 0 : random(1 << size) });
  }
  assert.ok(checked > 10_000 && plain > 500, `${checked} drops, ${plain} plain`);
});

test('rows revealed by «Ещё» are hidden again after the project was collapsed and opened', (t) => {
  const threads = Array.from({ length: 8 }, (_, i) => thread(`t${i}`, { updatedAt: NOW - i }));
  sdk.settings.moreStep = 2;
  const view = live(ProjectGroup, groupProps(threads));
  t.after(view.unmount);
  view.click('Ещё 5');
  assert.equal(rowIds(view.html()).length, 5);
  view.show(groupProps(threads, { expanded: false }));
  assert.deepEqual(rowIds(view.html()), []);
  view.show(groupProps(threads));
  assert.deepEqual(rowIds(view.html()), ['t0', 't1', 't2']);
  assert.equal(buttonNames(view.html()).at(-1), 'Ещё 5');
});

test('an archived project stops at the project limit and shows the open thread', () => {
  const threads = Array.from({ length: 8 }, (_, i) => thread(`t${i}`, { isArchived: true, updatedAt: NOW - i }));
  const [entry] = inboxSections(threads, [project], DEFAULT_PREFS, '', new Set(), NOW).archivedProjects;
  const rows = (activeThreadId) => render(ArchivedRows, { rows: entry.rows, ctx: context({ activeThreadId }) });
  assert.deepEqual(rowIds(rows(null)), ['t0', 't1', 't2']);
  assert.equal(buttonNames(rows(null)).at(-1), 'Ещё 5');
  assert.deepEqual(rowIds(rows('t6')), ['t0', 't1', 't2', 't6']);
  assert.equal(buttonNames(rows('t6')).at(-1), 'Ещё 4');
});

test('CollapsibleSection counts its rows in the header and renders them only while open', () => {
  const section = (open) => render(CollapsibleSection, { title: 'Работают', count: 2, open, onToggle: noop }, createElement('p', null, 'child'));
  assert.deepEqual(buttons(section(true)), [{ name: '▾ Работают · 2', expanded: 'true' }]);
  assert.match(section(true), /<p>child<\/p>/);
  assert.deepEqual(buttons(section(false)), [{ name: '▸ Работают · 2', expanded: 'false' }]);
  assert.doesNotMatch(section(false), /child/);
});

test('CappedRows stops at the limit from the settings and says how many are left', () => {
  const list = () => render(CappedRows, { items: Array.from({ length: 13 }, (_, i) => i), render: (i) => createElement('p', { key: i }, i) });
  const rows = (html) => html.match(/<p>/g).length;
  assert.equal(rows(list()), 10);
  assert.deepEqual(buttonNames(list()), ['Ещё 3']);
  sdk.settings.sectionVisible = 5;
  assert.equal(rows(list()), 5);
  assert.deepEqual(buttonNames(list()), ['Ещё 8']);
  sdk.settings.sectionVisible = 13;
  assert.deepEqual(buttonNames(list()), []);
});

test('CappedRows: «Ещё» brings a full step of new rows, and the kept row then stands in its place once', () => {
  const items = Array.from({ length: 9 }, (_, i) => i);
  const page = (extra, kept) => {
    const { rows, left } = cappedRows(items, 5, extra, (i) => i === kept);
    return [rows.join(''), left];
  };
  assert.deepEqual(page(0, 7), ['012347', 3]);
  assert.deepEqual(page(1, 7), ['0123457', 2]);
  assert.deepEqual(page(1, 5), ['0123456', 2]);
  assert.deepEqual(page(3, 7), ['012345678', 0]);
  assert.deepEqual(page(10, 7), ['012345678', 0]);
  assert.deepEqual(page(0, 2), ['01234', 4]);
});

test('the language setting changes the accessible names', () => {
  sdk.settings.language = 'en';
  assert.deepEqual(buttonNames(row({ ...unread, servers: 1 })), ['Stop server', 'Later', 'Close', 'Archive', 'More']);
  assert.match(row(unread), /class="sr-only">, Finished</);
  assert.deepEqual(buttonNames(projectGroup([thread('t1')], { expanded: false })).slice(1), ['New thread in project', 'Hide project', 'Project icon and colour', 'Pin project']);
  sdk.settings.language = 'ru';
  assert.deepEqual(buttonNames(projectGroup([thread('t1')], { expanded: false })).slice(1), ['Новый тред в проекте', 'Скрыть проект', 'Иконка и цвет проекта', 'Закрепить проект']);
});

test('the open thread is tinted with its project colour and has a stripe; other rows stay plain', () => {
  const open = row({}, { ctx: { activeThreadId: 't1', activeColor: '#123456' } });
  assert.match(open, /bbs-thread-current bbs-thread-stripe/);
  assert.match(open, /--bbs-project:#123456/);
  const other = row({}, { ctx: { activeThreadId: 't2', activeColor: '#123456' } });
  assert.doesNotMatch(other, /bbs-thread-|--bbs-project/);
  // Without the stripe the tint stays, and nothing else in the row changes.
  const plain = row({}, { ctx: { activeThreadId: 't1', activeColor: '#123456', activeStripe: false } });
  assert.equal(plain, open.replace(' bbs-thread-stripe', ''));
  // The highlight setting is off: the grey background of before.
  const off = row({}, { ctx: { activeThreadId: 't1' } });
  assert.match(off, /bg-sidebar-accent\/70/);
  assert.doesNotMatch(off, /bbs-thread-/);
});

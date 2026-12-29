import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PREFS, LIMIT_DEFAULTS, LIMIT_RANGES, PROJECT_ICONS, PROJECT_SWATCHES, inboxSections, postponeThread,
  projectChips, relativeTime, sameNode, setProjectStyle, threadState, togglePinned, toggleExpanded,
  unpostponeThread, SECTION_COLLAPSED_DEFAULTS, SECTION_IDS, SECTION_TITLE_KEYS, sectionCollapsed, moveProject, moveThread, reorder, closeThread, toggleHidden, unsentThreads,
  moveSection, orderedSections, toggleSection, visibleSections,
} from '../lib/model.ts';
import { DICTS } from '../lib/i18n.ts';

let seq = 0;
function thread(over = {}) {
  seq += 1;
  return {
    id: `t${seq}`, projectId: 'p1', parentThreadId: null, displayTitle: `Thread ${seq}`,
    status: 'idle', hasPendingInteraction: false, indicator: 'none', isUnread: false,
    isArchived: false, host: null, createdAt: 500, updatedAt: 1000, latestAttentionAt: 0, queuedWork: 'none',
    activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 0, planMode: 0 }, ...over,
  };
}
const prefs = (over = {}) => ({ ...DEFAULT_PREFS, ...over });
const pp = (at, until = null) => ({ at, until });
const ids = (items) => items.map((i) => i.thread.id);
const P1 = { id: 'p1', name: 'Alpha' };
const P2 = { id: 'p2', name: 'Beta' };

test('threadState: every branch', () => {
  assert.equal(threadState(thread({ updatedAt: 500 }), pp(500)), 'postponed');
  assert.equal(threadState(thread({ hasPendingInteraction: true }), undefined), 'needs');
  assert.equal(threadState(thread({ indicator: 'waiting-for-input' }), undefined), 'needs');
  assert.equal(threadState(thread({ status: 'error' }), undefined), 'failed');
  assert.equal(threadState(thread({ indicator: 'unread-error' }), undefined), 'failed');
  for (const status of ['active', 'starting']) {
    assert.equal(threadState(thread({ status }), undefined), 'working');
  }
  assert.equal(threadState(thread({ isUnread: true }), undefined), 'unread');
  assert.equal(threadState(thread(), undefined), 'done');
});

test('threadState: priority order, first match wins', () => {
  const all = thread({ hasPendingInteraction: true, status: 'error', isUnread: true, updatedAt: 100 });
  assert.equal(threadState(all, pp(100)), 'postponed');
  assert.equal(threadState(all, undefined), 'needs');
  assert.equal(threadState({ ...all, hasPendingInteraction: false }, undefined), 'failed');
  assert.equal(threadState({ ...all, hasPendingInteraction: false, status: 'active' }, undefined), 'working');
  assert.equal(threadState({ ...all, hasPendingInteraction: false, status: 'idle' }, undefined), 'unread');
});

test('postpone dropped only by a new question or error; closed (read) thread is grey', () => {
  const t = thread({ hasPendingInteraction: true, updatedAt: 2000 });
  assert.equal(threadState(t, pp(2000)), 'postponed');
  assert.equal(threadState({ ...t, latestAttentionAt: 2001 }, pp(2000)), 'needs');
  assert.equal(threadState({ ...t, latestAttentionAt: 2001, status: 'error', hasPendingInteraction: false }, pp(2000)), 'failed');
  assert.equal(threadState({ ...t, latestAttentionAt: 2001, isUnread: true, hasPendingInteraction: false }, pp(2000)), 'postponed');
  // "Закрыть": postpone dropped + marked read -> grey
  const prefs = unpostponeThread(postponeThread(DEFAULT_PREFS, t), t.id);
  assert.deepEqual(prefs.postponed, {});
  assert.equal(threadState({ ...t, hasPendingInteraction: false, isUnread: false }, prefs.postponed[t.id]), 'done');
});

test('prefs helpers do not mutate and toggle', () => {
  const a = postponeThread(DEFAULT_PREFS, { id: 'x', latestAttentionAt: 5 });
  assert.deepEqual(DEFAULT_PREFS.postponed, {});
  assert.deepEqual(a.postponed, { x: pp(5) });
  assert.deepEqual(togglePinned(togglePinned(DEFAULT_PREFS, 'p'), 'p').pinned, []);
  assert.deepEqual(togglePinned(DEFAULT_PREFS, 'p').pinned, ['p']);
  assert.deepEqual(toggleExpanded(DEFAULT_PREFS, 'p').expanded, ['p']);
});

test('waiting section: urgency needs > failed > unread > postponed, then recency; postponed counts in the section', () => {
  const need = thread({ projectId: 'p2', hasPendingInteraction: true, updatedAt: 10 });
  const fail = thread({ status: 'error', updatedAt: 50 });
  const unreadOld = thread({ isUnread: true, updatedAt: 20 });
  const unreadNew = thread({ projectId: 'p2', isUnread: true, updatedAt: 30 });
  const parked = thread({ isUnread: true, updatedAt: 900 });
  const s = inboxSections(
    [parked, unreadOld, fail, unreadNew, need],
    [P1, P2],
    prefs({ postponed: { [parked.id]: pp(900) } }),
  );
  assert.deepEqual(ids(s.waiting), [need.id, fail.id, unreadNew.id, unreadOld.id, parked.id]);
  assert.deepEqual(s.waiting.map((i) => i.state), ['needs', 'failed', 'unread', 'unread', 'postponed']);
  assert.equal(s.postponed, undefined);
  assert.equal(s.waiting[0].project.id, 'p2');
});

test('working section: active|starting, recent first; not in waiting or tree', () => {
  const a = thread({ status: 'active', updatedAt: 5 });
  const b = thread({ status: 'starting', updatedAt: 9 });
  const s = inboxSections([a, b], [P1], prefs());
  assert.deepEqual(ids(s.working), [b.id, a.id]);
  assert.deepEqual(s.waiting, []);
  assert.equal(s.projects[0].rows.length + s.projects[0].hidden.length, 2);
  assert.ok(s.projects[0].rows.every((n) => n.state === 'working'));
  assert.equal(s.projects[0].count, 2);
});

test('pending (queued, not started) is never working', () => {
  const q = thread({ status: 'pending', queuedWork: 'waiting' });
  const s = inboxSections([q], [P1], prefs());
  assert.deepEqual(s.working, []);
  assert.notEqual(threadState(q, undefined), 'working');
  assert.equal(threadState(q, pp(1), undefined), 'postponed'); // not working, so the postpone mark still acts
  assert.deepEqual(unsentThreads([q], new Set()).map((x) => x.id), [q.id]);
});

test('project tree: every thread with a state shows; plain done ones fill up to 3', () => {
  const done = Array.from({ length: 5 }, (_, i) => thread({ updatedAt: 100 + i }));
  const need = thread({ hasPendingInteraction: true, updatedAt: 50 });
  const s = inboxSections([...done, need], [P1], prefs());
  assert.equal(LIMIT_DEFAULTS.projectVisible, 3);
  const [project] = s.projects;
  assert.deepEqual(project.rows.map((n) => n.thread.id), [done[4].id, done[3].id, need.id]);
  assert.equal(project.hidden.length, 3);
  assert.equal(project.count, 6);
  assert.deepEqual(ids(s.waiting), [need.id]);
});

test('project tree: projectVisible sets how many plain done threads show (0, 1, 5)', () => {
  const done = Array.from({ length: 8 }, (_, i) => thread({ updatedAt: 100 + i }));
  const need = thread({ hasPendingInteraction: true, updatedAt: 50 });
  const project = (visible) => inboxSections([...done, need], [P1], prefs(), '', new Set(), 1000, visible).projects[0];
  // The thread with a state always shows; `visible` counts only against plain done ones.
  for (const [visible, shown] of [[0, 1], [1, 1], [5, 5]]) {
    const p = project(visible);
    assert.equal(p.rows.length, shown, `visible=${visible}`);
    assert.equal(p.rows.length + p.hidden.length, 9);
  }
  assert.deepEqual(project(5).rows.map((n) => n.thread.id), [done[7], done[6], done[5], done[4], need].map((x) => x.id));
});

test('limit defaults sit inside their ranges', () => {
  for (const [key, value] of Object.entries(LIMIT_DEFAULTS)) {
    assert.ok(value >= LIMIT_RANGES[key].min && value <= LIMIT_RANGES[key].max, key);
  }
});

test('project tree: 7 unread threads all show, plain done ones go under «Ещё»', () => {
  const unread = Array.from({ length: 7 }, (_, i) => thread({ isUnread: true, updatedAt: 200 + i }));
  const done = Array.from({ length: 4 }, (_, i) => thread({ updatedAt: 100 + i }));
  const [project] = inboxSections([...unread, ...done], [P1], prefs()).projects;
  assert.equal(project.rows.length, 7);
  assert.ok(project.rows.every((n) => n.state === 'unread'));
  assert.equal(project.hidden.length, 4);
});

test('project tree: a draft or a queued message counts as a state', () => {
  const done = Array.from({ length: 4 }, (_, i) => thread({ updatedAt: 100 + i }));
  const draft = thread({ updatedAt: 10 });
  const queued = thread({ updatedAt: 5, queuedWork: 'waiting' });
  const [project] = inboxSections([...done, draft, queued], [P1], prefs(), '', new Set([draft.id])).projects;
  const shown = project.rows.map((n) => n.thread.id);
  assert.ok(shown.includes(draft.id) && shown.includes(queued.id));
  assert.equal(project.rows.length, 3);
});

test('postponed thread stays in waiting with state postponed; a newer update returns it as needs', () => {
  const t = thread({ hasPendingInteraction: true, updatedAt: 100 });
  assert.equal(inboxSections([t], [P1], prefs({ postponed: { [t.id]: pp(100) } })).waiting[0].state, 'postponed');
  assert.equal(inboxSections([{ ...t, latestAttentionAt: 101 }], [P1], prefs({ postponed: { [t.id]: pp(100) } })).waiting[0].state, 'needs');
});

test('Закрыть: unpostpone + read -> thread moves from waiting to the project tree', () => {
  const t = thread({ isUnread: true, updatedAt: 100 });
  const p = postponeThread(DEFAULT_PREFS, t);
  assert.deepEqual(ids(inboxSections([t], [P1], p).waiting), [t.id]);
  const closed = unpostponeThread(p, t.id);
  const s = inboxSections([{ ...t, isUnread: false }], [P1], closed);
  assert.deepEqual(s.waiting, []);
  assert.deepEqual(s.projects[0].rows.map((n) => n.thread.id), [t.id]);
});

test('project order: pinned first, then most recent updatedAt; empty projects hidden', () => {
  const P3 = { id: 'p3', name: 'Gamma' };
  const P4 = { id: 'p4', name: 'Empty' };
  const threads = [
    thread({ projectId: 'p1', updatedAt: 10 }),
    thread({ projectId: 'p2', updatedAt: 30 }),
    thread({ projectId: 'p3', updatedAt: 20 }),
    thread({ projectId: 'p3', updatedAt: 5, isArchived: true }),
  ];
  const order = (pr) => inboxSections(threads, [P1, P2, P3, P4], pr).projects.map((p) => p.project.id);
  assert.deepEqual(order(prefs()), ['p2', 'p3', 'p1']);
  assert.deepEqual(order(prefs({ pinned: ['p1'] })), ['p1', 'p2', 'p3']);
  assert.equal(inboxSections(threads, [P1, P2, P3], prefs({ pinned: ['p1'] })).projects[0].pinned, true);
});

test('children nested under the parent in the tree; unknown parent is a root; cycle safe', () => {
  const parent = thread({ updatedAt: 10 });
  const kid = thread({ parentThreadId: parent.id, updatedAt: 20 });
  const orphan = thread({ parentThreadId: 'gone', updatedAt: 5 });
  const s = inboxSections([parent, kid, orphan], [P1], prefs());
  const rows = s.projects[0].rows;
  assert.deepEqual(rows.map((n) => n.thread.id), [parent.id, orphan.id]);
  assert.deepEqual(rows[0].children.map((n) => n.thread.id), [kid.id]);
  const a = thread({ id: 'ca' }); const b = thread({ id: 'cb' });
  a.parentThreadId = 'cb'; b.parentThreadId = 'ca';
  assert.doesNotThrow(() => inboxSections([a, b], [P1], prefs()));
});

test('a waiting child is in waiting and nested under its parent in the tree', () => {
  const parent = thread({ updatedAt: 10 });
  const kid = thread({ parentThreadId: parent.id, hasPendingInteraction: true });
  const s = inboxSections([parent, kid], [P1], prefs());
  assert.deepEqual(ids(s.waiting), [kid.id]);
  assert.deepEqual(s.projects[0].rows.map((n) => [n.thread.id, n.children.length]), [[parent.id, 1]]);
  assert.equal(s.projects[0].rows[0].children[0].state, 'needs');
});

test('filter: case-insensitive over title and project name, across all sections', () => {
  const need = thread({ displayTitle: 'Fix LOGIN bug', hasPendingInteraction: true });
  const work = thread({ displayTitle: 'login refactor', status: 'active' });
  const done = thread({ displayTitle: 'Login docs' });
  const other = thread({ displayTitle: 'Billing' });
  const arch = thread({ displayTitle: 'old login', isArchived: true });
  const s = inboxSections([need, work, done, other, arch], [P1], prefs(), 'login');
  assert.deepEqual(ids(s.waiting), [need.id]);
  assert.deepEqual(ids(s.working), [work.id]);
  assert.deepEqual(s.projects[0].rows.map((n) => n.thread.id).sort(), [need.id, work.id, done.id].sort());
  assert.deepEqual(ids(s.archived), [arch.id]);
  // project name match keeps every thread of the project
  assert.equal(inboxSections([need, other], [P1], prefs(), 'ALPHA').projects[0].count, 2);
  assert.deepEqual(inboxSections([other], [P1], prefs(), 'zzz').projects, []);
});

test('archived: separate section, most recent first, never in waiting/working/tree', () => {
  const a = thread({ isArchived: true, updatedAt: 5, hasPendingInteraction: true });
  const b = thread({ isArchived: true, updatedAt: 9 });
  const live = thread();
  const s = inboxSections([a, b, live], [P1], prefs());
  assert.deepEqual(ids(s.archived), [b.id, a.id]);
  assert.deepEqual(s.waiting, []);
  assert.equal(s.projects[0].count, 1);
});

test('relativeTime boundaries', () => {
  const now = 10_000_000_000;
  const ago = (ms) => relativeTime(now - ms, now, DICTS.ru);
  const M = 60_000, H = 60 * M, D = 24 * H;
  assert.equal(ago(0), 'сейчас');
  assert.equal(ago(M - 1), 'сейчас');
  assert.equal(ago(M), '1м');
  assert.equal(ago(5 * M), '5м');
  assert.equal(ago(H - 1), '59м');
  assert.equal(ago(H), '1ч');
  assert.equal(ago(D - 1), '23ч');
  assert.equal(ago(D), 'вчера');
  assert.equal(ago(2 * D - 1), 'вчера');
  assert.equal(ago(2 * D), '2д');
  assert.equal(ago(10 * D), '10д');
  assert.equal(relativeTime(now + 5000, now, DICTS.ru), 'сейчас');
});

test('projectChips: every project gets a distinct icon, deterministic, override wins', () => {
  const projects = Array.from({ length: 35 }, (_, i) => ({ id: `p${i}`, name: `Project ${i}` }));
  const chips = projectChips(projects, DEFAULT_PREFS);
  const icons = projects.map((p) => chips.get(p.id).icon);
  assert.equal(new Set(icons).size, projects.length);
  for (const icon of icons) assert.ok(PROJECT_ICONS.includes(icon));
  // Same input, same output; order of the input list does not matter.
  const again = projectChips([...projects].reverse(), DEFAULT_PREFS);
  for (const p of projects) assert.deepEqual(again.get(p.id), chips.get(p.id));
  // An override keeps its icon and colour; nobody else gets that icon.
  const taken = icons[5];
  const custom = projectChips(projects, prefs({ projectStyle: { p0: { icon: taken, color: '#0091ff' } } }));
  assert.equal(custom.get('p0').icon, taken);
  assert.equal(custom.get('p0').color, '#0091ff');
  const others = projects.slice(1).map((p) => custom.get(p.id).icon);
  assert.ok(!others.includes(taken));
  assert.equal(new Set(others).size, others.length);
  // Colour only override keeps an automatic icon.
  const colourOnly = projectChips(projects, prefs({ projectStyle: { p1: { color: '#d6409f' } } }));
  assert.equal(colourOnly.get('p1').color, '#d6409f');
  assert.ok(PROJECT_ICONS.includes(colourOnly.get('p1').icon));
  assert.equal(PROJECT_ICONS.length, 80);
  assert.equal(new Set(PROJECT_ICONS).size, PROJECT_ICONS.length);
  assert.ok(PROJECT_SWATCHES.length >= 12);
});

test('projectChips: the same look is the same object, so rows skip an update of another thread', () => {
  const before = projectChips([P1, P2], DEFAULT_PREFS);
  const after = projectChips([{ ...P1 }, { ...P2 }], DEFAULT_PREFS);
  assert.ok(before.get('p1'));
  assert.equal(after.get('p1'), before.get('p1'));
  assert.equal(after.get('p2'), before.get('p2'));
  const recoloured = projectChips([P1, P2], prefs({ projectStyle: { p1: { color: '#123456' } } }));
  assert.deepEqual(recoloured.get('p1'), { icon: before.get('p1').icon, color: '#123456' });
});

test('sameNode: a rebuilt tree equals itself until a thread, a state or a child changes at any depth', () => {
  const root = thread({ id: 'root' });
  const child = thread({ id: 'child', parentThreadId: 'root' });
  const leaf = thread({ id: 'leaf', parentThreadId: 'child' });
  const tree = (threads, over) => inboxSections(threads, [P1], prefs(over), '', new Set(), 5000).projects[0].rows[0];
  const base = tree([root, child, leaf]);
  assert.equal(base.children[0].children[0].thread, leaf);
  assert.notEqual(tree([root, child, leaf]), base);
  assert.equal(sameNode(base, tree([root, child, leaf])), true);
  assert.equal(sameNode(base, tree([{ ...root }, child, leaf])), false);
  assert.equal(sameNode(base, tree([root, child, { ...leaf }])), false);
  assert.equal(sameNode(base, tree([root, child, leaf], { postponed: { leaf: pp(0) } })), false);
  assert.equal(sameNode(base, tree([root, child])), false);
  assert.equal(sameNode(tree([root, child]), base), false);
});

test('setProjectStyle: set, merge, clear; does not mutate', () => {
  const a = setProjectStyle(DEFAULT_PREFS, 'p1', { icon: 'Bug' });
  assert.deepEqual(a.projectStyle, { p1: { icon: 'Bug' } });
  assert.deepEqual(DEFAULT_PREFS.projectStyle, {});
  const b = setProjectStyle(a, 'p1', { icon: 'Bug', color: '#d6a200' });
  assert.deepEqual(b.projectStyle, { p1: { icon: 'Bug', color: '#d6a200' } });
  const c = setProjectStyle(b, 'p1', { ...b.projectStyle.p1, icon: undefined });
  assert.deepEqual(c.projectStyle, { p1: { color: '#d6a200' } });
  assert.deepEqual(setProjectStyle(c, 'p1', {}).projectStyle, {});
});

const P3 = { id: 'p3', name: 'Gamma' };
const order = (s) => s.projects.map((x) => x.project.id);

test('reorder: before an item, to the end, unknown beforeId = end', () => {
  assert.deepEqual(reorder(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b']);
  assert.deepEqual(reorder(['a', 'b', 'c'], 'a', null), ['b', 'c', 'a']);
  assert.deepEqual(reorder(['a', 'b'], 'a', 'zz'), ['b', 'a']);
});

test('moveProject: within regular and within pinned; drop into the other group is a no-op', () => {
  const live = [thread({ projectId: 'p1', updatedAt: 3 }), thread({ projectId: 'p2', updatedAt: 2 }), thread({ projectId: 'p3', updatedAt: 1 })];
  let p = prefs();
  assert.deepEqual(order(inboxSections(live, [P1, P2, P3], p)), ['p1', 'p2', 'p3']);
  p = moveProject(p, ['p1', 'p2', 'p3'], 'p3', 'p1');
  assert.deepEqual(order(inboxSections(live, [P1, P2, P3], p)), ['p3', 'p1', 'p2']);
  p = { ...p, pinned: ['p1', 'p2'] };
  assert.deepEqual(order(inboxSections(live, [P1, P2, P3], p)), ['p1', 'p2', 'p3']);
  p = moveProject(p, ['p1', 'p2'], 'p2', 'p1');
  assert.deepEqual(order(inboxSections(live, [P1, P2, P3], p)), ['p2', 'p1', 'p3']);
  const same = moveProject(p, ['p1', 'p2'], 'p1', 'p3');
  assert.equal(same, p);
});

test('moveThread: manual order applies before the «Ещё N» cut; new threads go on top', () => {
  const ts = [1, 2, 3, 4, 5].map((n) => thread({ updatedAt: n }));
  const roots = (s) => [...s.projects[0].rows, ...s.projects[0].hidden].map((n) => n.thread.id);
  const shown = roots(inboxSections(ts, [P1], prefs()));
  assert.deepEqual(shown, ts.map((x) => x.id).reverse());
  const p = moveThread(prefs(), 'p1', shown, ts[0].id, shown[0]);
  const s = inboxSections(ts, [P1], p);
  assert.equal(s.projects[0].rows[0].thread.id, ts[0].id);
  assert.equal(s.projects[0].rows.length, LIMIT_DEFAULTS.projectVisible);
  const fresh = thread({ updatedAt: 0 });
  assert.equal(inboxSections([...ts, fresh], [P1], p).projects[0].rows[0].thread.id, fresh.id);
  assert.equal(moveThread(p, 'p1', shown, 'nope', null), p);
});

test('prefs without the new fields still sort (old record merged over defaults)', () => {
  const old = { postponed: {}, pinned: [], expanded: [], projectStyle: {} };
  const s = inboxSections([thread()], [P1], { ...DEFAULT_PREFS, ...old });
  assert.equal(s.projects.length, 1);
});

test('archivedProjects: only projects with archived threads, tree inside, newest first', () => {
  const parent = thread({ projectId: 'p2', isArchived: true, updatedAt: 9 });
  const child = thread({ projectId: 'p2', isArchived: true, updatedAt: 4, parentThreadId: parent.id });
  const a = thread({ projectId: 'p1', isArchived: true, updatedAt: 2 });
  const s = inboxSections([parent, child, a, thread({ projectId: 'p3' })], [P1, P2, P3], prefs());
  assert.deepEqual(s.archivedProjects.map((x) => x.project.id), ['p2', 'p1']);
  assert.equal(s.archivedProjects[0].count, 2);
  assert.equal(s.archivedProjects[0].rows.length, 1);
  assert.equal(s.archivedProjects[0].rows[0].children[0].thread.id, child.id);
});

test('closeThread: needs/failed go to done until a newer update', () => {
  const need = thread({ hasPendingInteraction: true, updatedAt: 100 });
  const fail = thread({ status: 'error', updatedAt: 100 });
  let p = closeThread(prefs(), need, 'needs');
  p = closeThread(p, fail, 'failed');
  assert.equal(threadState(need, undefined, p.closed[need.id]), 'done');
  assert.equal(threadState(fail, undefined, p.closed[fail.id]), 'done');
  const s = inboxSections([need, fail], [P1], p);
  assert.deepEqual(s.waiting, []);
  assert.equal(s.projects[0].count, 2);
  assert.equal(threadState({ ...need, latestAttentionAt: 101 }, undefined, p.closed[need.id]), 'needs');
  assert.equal(threadState(thread({ status: 'active', updatedAt: 100 }), undefined, 100), 'working');
});

test('closeThread survives markRead bumping updatedAt; only new attention reopens', () => {
  const need = thread({ hasPendingInteraction: true, updatedAt: 100, latestAttentionAt: 90 });
  const p = closeThread(prefs(), need, 'needs');
  const afterRead = { ...need, updatedAt: 150 };
  assert.equal(threadState(afterRead, undefined, p.closed[need.id]), 'done');
  assert.deepEqual(inboxSections([afterRead], [P1], p).waiting, []);
  assert.equal(threadState({ ...afterRead, latestAttentionAt: 160 }, undefined, p.closed[need.id]), 'needs');
});

test('postpone works on any thread, outlives work and its end; a new question brings it back', () => {
  const done = thread({ updatedAt: 100, latestAttentionAt: 50 });
  const p = postponeThread(prefs(), done);
  const read = { ...done, updatedAt: 200 };
  assert.equal(threadState(read, p.postponed[done.id]), 'postponed');
  assert.deepEqual(inboxSections([read], [P1], p).waiting.map((i) => [i.thread.id, i.state]), [[done.id, 'postponed']]);
  assert.equal(threadState({ ...read, status: 'active', latestAttentionAt: 300 }, p.postponed[done.id]), 'working');
  assert.equal(threadState({ ...read, isUnread: true, latestAttentionAt: 300 }, p.postponed[done.id]), 'postponed');
  assert.equal(threadState({ ...read, indicator: 'waiting-for-input', latestAttentionAt: 300 }, p.postponed[done.id]), 'needs');
});

test('hidden projects leave the tree for the hidden list; their waiting threads stay on top', () => {
  const need = thread({ projectId: 'p2', hasPendingInteraction: true });
  const live = [thread({ projectId: 'p1' }), need];
  const p = toggleHidden(prefs(), 'p2');
  const s = inboxSections(live, [P1, P2], p);
  assert.deepEqual(order(s), ['p1']);
  assert.deepEqual(s.hiddenProjects.map((x) => x.project.id), ['p2']);
  assert.deepEqual(ids(s.waiting), [need.id]);
  assert.deepEqual(toggleHidden(p, 'p2').hiddenProjects, []);
});

test('a postponed thread that starts working leaves «Ждут тебя» for «Работают»', () => {
  const t = thread({ updatedAt: 100, latestAttentionAt: 50 });
  const p = postponeThread(prefs(), t);
  const busy = { ...t, status: 'active', updatedAt: 200 };
  assert.equal(threadState(busy, p.postponed[t.id]), 'working');
  const s = inboxSections([busy], [P1], p);
  assert.deepEqual(ids(s.working), [t.id]);
  assert.deepEqual(s.waiting, []);
});

test('«Позже» works on a thread waiting for the user inside a running turn', () => {
  const t = thread({ status: 'active', hasPendingInteraction: true, updatedAt: 150, latestAttentionAt: 100 });
  const p = postponeThread(prefs(), t);
  assert.equal(threadState(t, p.postponed[t.id]), 'postponed');
  assert.equal(threadState(t, undefined), 'needs');
});

test('unsentThreads: drafts plus queued or failed messages, live only, newest first', () => {
  const draft = thread({ updatedAt: 1 });
  const held = thread({ queuedWork: 'waiting', updatedAt: 3 });
  const failed = thread({ queuedWork: 'failed', updatedAt: 2 });
  const plain = thread();
  const archived = thread({ queuedWork: 'waiting', isArchived: true });
  assert.deepEqual(unsentThreads([draft, held, failed, plain, archived], new Set([draft.id])).map((t) => t.id), [held.id, failed.id, draft.id]);
});

test('idle thread with a background command, agent or workflow is working, even when unread', () => {
  const none = { workflows: 0, backgroundAgents: 0, backgroundCommands: 0, planMode: 0 };
  for (const key of ['backgroundCommands', 'backgroundAgents', 'workflows']) {
    // bb shows one indicator: unread wins over background, so only activity counters tell.
    const t = thread({ status: 'idle', isUnread: true, indicator: 'unread-success', activity: { ...none, [key]: 1 } });
    assert.equal(threadState(t, undefined), 'working', key);
  }
  assert.equal(threadState(thread({ status: 'idle', isUnread: true, indicator: 'unread-success', activity: none }), undefined), 'unread');
});

test('idle thread with only servers is done or unread', () => {
  const t = thread({ servers: 2 });
  assert.equal(threadState(t, undefined), 'done');
  assert.equal(threadState({ ...t, isUnread: true }, undefined), 'unread');
  assert.equal(threadState({ ...t, activity: { ...t.activity, backgroundCommands: 1 } }, undefined), 'working');
});

test('canClose: finished («Завершён»), failed and postponed threads', async () => {
  const { canClose } = await import('../lib/model.ts');
  const finished = thread();
  const allowed = ['needs', 'failed', 'working', 'unread', 'postponed', 'done'].filter((state) => canClose(finished, state));
  assert.deepEqual(allowed, ['failed', 'unread', 'postponed']);
});

test('canClose: a postponed thread closes only when it neither works nor waits for an answer', async () => {
  const { canClose } = await import('../lib/model.ts');
  const closable = (over) => canClose(thread(over), 'postponed');
  assert.equal(closable({ hasPendingInteraction: true, status: 'active' }), false);
  assert.equal(closable({ indicator: 'waiting-for-input' }), false);
  assert.equal(closable({ status: 'active' }), false);
  assert.equal(closable({ activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 1 } }), false);
  assert.equal(closable({ isUnread: true }), true);
  assert.equal(closable({ status: 'error' }), true);
  assert.equal(closable({}), true);
});

/** A drop as project-group.tsx does it. `extra`: how many rows «Ещё» revealed. */
async function drop(section, p, id, target, side, extra = 0) {
  const { load } = await import('./helpers/render.mjs');
  const { cappedRows } = await load('components/more-row.tsx');
  const { dropBefore } = await import('../lib/model.ts');
  return moveThread(p, section.project.id, section.rootIds, id, dropBefore(section, (items, cap) => cappedRows(items, cap, extra), new Set(), id, target, side));
}

/** t0..t7, newest first; t7 is unread, so it is lifted above the hidden t2..t6. */
const eight = () => Array.from({ length: 8 }, (_, n) => thread({ id: `t${n}`, updatedAt: 100 - n, isUnread: n === 7 }));
const project = (threads, p) => inboxSections(threads, [P1], p, '', new Set(), 0, 3).projects[0];
const shownRows = (section) => section.rows.map((n) => n.thread.id);

test('drag: only the dragged thread moves; a lifted unread thread keeps its place', async () => {
  const threads = eight();
  const section = project(threads, prefs());
  assert.deepEqual(shownRows(section), ['t0', 't1', 't7']);
  const p = await drop(section, prefs(), 't1', 't0', 'before');
  const read = project(threads.map((t) => ({ ...t, isUnread: false })), p);
  assert.deepEqual([...read.rows, ...read.hidden].map((n) => n.thread.id), ['t1', 't0', 't2', 't3', 't4', 't5', 't6', 't7']);
});

test('drag: the thread lands next to the row it was dropped on, as displayed', async () => {
  const threads = eight();
  const section = project(threads, prefs());
  const after = async (id, target, side) => shownRows(project(threads, await drop(section, prefs(), id, target, side)));
  assert.deepEqual(await after('t0', 't1', 'after'), ['t1', 't0', 't7']);
  // Right before t7 in the full order it would fall behind the hidden t2..t6 and vanish from view.
  assert.deepEqual(await after('t0', 't7', 'before'), ['t1', 't0', 't7']);
  assert.deepEqual(await after('t1', 't7', 'before'), ['t0', 't1', 't7']);
  assert.deepEqual(await after('t7', 't0', 'before'), ['t7', 't0', 't1']);
});

test('drag: a drop that leaves the thread where it is changes nothing', async () => {
  const threads = eight();
  const section = inboxSections(threads, [P1], prefs(), '', new Set(), 0, 2).projects[0];
  assert.deepEqual(shownRows(section), ['t0', 't7']);
  // t1 from the opened tail onto t7: the row above t7 is t0, and t1 already follows it.
  const p = prefs();
  assert.equal(await drop(section, p, 't1', 't7', 'before', 1), p);
});

test('drag: a thread that left the project before the drop changes nothing', async () => {
  const p = prefs();
  const section = project(eight().filter((t) => t.id !== 't1'), p);
  for (const side of ['before', 'after']) assert.equal(await drop(section, p, 't1', 't0', side), p, side);
});

test('drag: below a lifted row a quiet thread stays in view, a waiting one lands right after it', async () => {
  const threads = eight();
  const section = project(threads, prefs());
  assert.deepEqual(shownRows(project(threads, await drop(section, prefs(), 't0', 't7', 'after'))), ['t1', 't0', 't7']);
  const waiting = threads.map((t) => (t.id === 't0' ? { ...t, isUnread: true } : t));
  assert.deepEqual(shownRows(project(waiting, await drop(project(waiting, prefs()), prefs(), 't0', 't7', 'after'))), ['t1', 't7', 't0']);
});

test('drag: between two lifted rows a quiet thread still stays in view', async () => {
  const threads = eight().map((t) => ({ ...t, isUnread: t.id === 't6' || t.id === 't7' }));
  const section = project(threads, prefs());
  assert.deepEqual(shownRows(section), ['t0', 't6', 't7']);
  assert.deepEqual(shownRows(project(threads, await drop(section, prefs(), 't0', 't7', 'before'))), ['t0', 't6', 't7']);
});

test('drag: a row revealed by «Ещё» under a lifted one takes the thread right before or after itself', async () => {
  const threads = eight();
  const section = project(threads, prefs());
  const order = async (side) => (await drop(section, prefs(), 't0', 't3', side, 5)).threadOrder.p1;
  assert.deepEqual(await order('before'), ['t1', 't2', 't0', 't3', 't4', 't5', 't6', 't7']);
  assert.deepEqual(await order('after'), ['t1', 't2', 't3', 't0', 't4', 't5', 't6', 't7']);
});

test('recent section: all done and waiting threads by latestAttentionAt desc, working/archived excluded', () => {
  const a = thread({ latestAttentionAt: 100, updatedAt: 900 });
  const b = thread({ latestAttentionAt: 300, updatedAt: 100 });
  const c = thread({ latestAttentionAt: 200, updatedAt: 500 });
  const tieOld = thread({ latestAttentionAt: 50, updatedAt: 10 });
  const tieNew = thread({ latestAttentionAt: 50, updatedAt: 20 });
  const working = thread({ status: 'active', latestAttentionAt: 999 });
  const archived = thread({ isArchived: true, latestAttentionAt: 998 });
  const waiting = thread({ isUnread: true, latestAttentionAt: 997 });
  const all = [a, tieOld, working, b, archived, waiting, c, tieNew];
  const s = inboxSections(all, [P1], prefs());
  assert.equal(LIMIT_DEFAULTS.recentVisible, 5);
  assert.deepEqual(ids(s.recent), [waiting.id, b.id, c.id, a.id, tieNew.id, tieOld.id]);
  assert.deepEqual(ids(s.waiting), [waiting.id]);
  assert.equal(LIMIT_RANGES.recentVisible.min, 1);
  assert.equal(LIMIT_RANGES.recentVisible.max, 200);
  assert.ok(s.projects[0].count === 7, 'threads stay in their project too');
  assert.equal(inboxSections(all, [P1], prefs(), 'thread', new Set()).recent.length, 6);
});

test('recent section: every waiting state keeps its own state there and stays in waiting; servers stay out', () => {
  const all = [
    thread({ id: 'done', latestAttentionAt: 3 }),
    thread({ id: 'late', isUnread: true, latestAttentionAt: 5 }),
    thread({ id: 'err', status: 'error', latestAttentionAt: 4 }),
    thread({ id: 'new', isUnread: true, latestAttentionAt: 2 }),
    thread({ id: 'ask', hasPendingInteraction: true, latestAttentionAt: 1 }),
    thread({ id: 'srv', servers: 1, latestAttentionAt: 9 }),
  ];
  const s = inboxSections(all, [P1], prefs({ postponed: { late: pp(5) } }));
  const states = (items) => items.map((item) => [item.thread.id, item.state]);
  assert.deepEqual(states(s.recent), [['late', 'postponed'], ['err', 'failed'], ['done', 'done'], ['new', 'unread'], ['ask', 'needs']]);
  assert.deepEqual(states(s.waiting), [['ask', 'needs'], ['err', 'failed'], ['new', 'unread'], ['late', 'postponed']]);
  assert.deepEqual(ids(s.servers), ['srv']);
});

test('sectionCollapsed: a stored boolean wins, anything else falls back to the section default', () => {
  for (const id of SECTION_IDS) {
    const key = `${id}Collapsed`;
    assert.equal(sectionCollapsed(undefined, id), SECTION_COLLAPSED_DEFAULTS[id]);
    assert.equal(sectionCollapsed({}, id), SECTION_COLLAPSED_DEFAULTS[id]);
    assert.equal(sectionCollapsed({ [key]: 'x' }, id), SECTION_COLLAPSED_DEFAULTS[id]);
    assert.equal(sectionCollapsed({ [key]: true }, id), true);
    assert.equal(sectionCollapsed({ [key]: false }, id), false);
    for (const lang of ['ru', 'en']) assert.ok(DICTS[lang][SECTION_TITLE_KEYS[id]], `${lang} ${id}`);
  }
});

test('sections: a done thread with servers goes to servers, not recent; a working one stays in working', () => {
  const srv = thread({ id: 'srv', servers: 1 });
  const busy = thread({ id: 'busy', servers: 1, status: 'active' });
  const plain = thread({ id: 'plain' });
  const s = inboxSections([srv, busy, plain], [P1], prefs());
  assert.deepEqual(s.servers.map((i) => i.thread.id), ['srv']);
  assert.deepEqual(s.working.map((i) => i.thread.id), ['busy']);
  assert.deepEqual(s.recent.map((i) => i.thread.id), ['plain']);
});

test('sections: default order, then the user order; unknown ids are ignored, unnamed ones follow; hidden ones leave the list', () => {
  assert.deepEqual(orderedSections(DEFAULT_PREFS), [...SECTION_IDS]);
  assert.deepEqual(orderedSections({ sectionOrder: ['projects', 'gone', 'recent', 'projects'] }), ['projects', 'recent', 'waiting', 'drafts', 'working', 'servers', 'hidden']);
  const moved = moveSection(moveSection(DEFAULT_PREFS, 'projects', -1), 'projects', -1);
  assert.deepEqual(orderedSections(moved), ['waiting', 'drafts', 'working', 'projects', 'servers', 'recent', 'hidden']);
  assert.equal(moveSection(DEFAULT_PREFS, 'waiting', -1), DEFAULT_PREFS);
  assert.equal(moveSection(DEFAULT_PREFS, 'hidden', 1), DEFAULT_PREFS);
  const hidden = toggleSection(moved, 'recent');
  assert.deepEqual(visibleSections(hidden), ['waiting', 'drafts', 'working', 'projects', 'servers', 'hidden']);
  assert.deepEqual(visibleSections(toggleSection(hidden, 'recent')), orderedSections(moved));
});

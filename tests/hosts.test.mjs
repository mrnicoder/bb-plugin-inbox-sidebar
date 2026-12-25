import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  countHostThreads, offlineHostBanner, orderHosts, resolveHostScope, sameHosts, scopeThreads, shortHostName, threadHostChip,
} from '../lib/hosts.ts';
import { DICTS } from '../lib/i18n.ts';
import { DEFAULT_PREFS, inboxSections } from '../lib/model.ts';

const lastSeenAt = new Date(2026, 9, 1, 7, 5).getTime();
const home = { id: 'home', name: 'Zulu Home', status: 'connected', lastSeenAt: null };
const remote = { id: 'remote', name: 'Alpha Remote', status: 'disconnected', lastSeenAt };
const spare = { id: 'spare', name: 'Beta Spare', status: 'disconnected', lastSeenAt: null };
const hosts = new Map([remote, home, spare].map((host) => [host.id, host]));

function thread(id, host, overrides = {}) {
  return {
    id, host, projectId: 'p1', parentThreadId: null, displayTitle: id, href: `/threads/${id}`,
    status: 'idle', hasPendingInteraction: false, indicator: 'none', isUnread: false,
    isArchived: false, createdAt: 100, updatedAt: 200, latestAttentionAt: 200, queuedWork: 'none',
    activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 0 }, ...overrides,
  };
}

test('tabs put the primary host first and sort the other hosts by name', () => {
  const input = Object.freeze([spare, home, remote]);
  assert.deepEqual(orderHosts(input, home.id).map((host) => host.id), ['home', 'remote', 'spare']);
  assert.deepEqual(orderHosts(input, null).map((host) => host.id), ['remote', 'spare', 'home']);
});

test('the machine list counts as the same until something shown changes', () => {
  const list = (over = {}, away = {}) => [{ ...home, ...over }, { ...remote, ...away }];
  assert.equal(sameHosts(list({ lastSeenAt: 1 }), list({ lastSeenAt: 2 })), true);
  assert.equal(sameHosts(list(), list({}, { lastSeenAt: lastSeenAt + 1 })), false);
  assert.equal(sameHosts(list(), list({ status: 'disconnected' })), false);
  assert.equal(sameHosts(list(), list({ name: 'New' })), false);
  assert.equal(sameHosts(list(), list().reverse()), false);
  assert.equal(sameHosts(list(), [home]), false);
});

test('All keeps every thread and host scopes assign null hosts to the primary host', () => {
  const threads = [thread('remote', remote), thread('home', home), thread('legacy', null), thread('other', spare)];
  const ids = (scope, primary = home.id) => scopeThreads(threads, scope, primary).map((item) => item.id);
  assert.deepEqual(ids(null), ['remote', 'home', 'legacy', 'other']);
  assert.deepEqual(ids(home.id), ['home', 'legacy']);
  assert.deepEqual(ids(remote.id), ['remote']);
  assert.deepEqual(ids(home.id, null), ['home']);
});

test('a removed tab or a single host returns the scope to All', () => {
  assert.equal(resolveHostScope(hosts, null), null);
  assert.equal(resolveHostScope(hosts, remote.id), remote.id);
  assert.equal(resolveHostScope(new Map([[home.id, home], [spare.id, spare]]), remote.id), null);
  assert.equal(resolveHostScope(new Map([[remote.id, remote]]), remote.id), null);
});

test('machine chips show only for non-primary hosts in All with multiple hosts', () => {
  const connectedRemote = { ...remote, status: 'connected' };
  assert.equal(threadHostChip(remote, hosts.size, null, home.id), remote);
  assert.equal(threadHostChip(connectedRemote, hosts.size, null, home.id), connectedRemote);
  assert.equal(threadHostChip(home, hosts.size, null, home.id), undefined);
  assert.equal(threadHostChip(remote, hosts.size, remote.id, home.id), undefined);
  assert.equal(threadHostChip(remote, hosts.size, home.id, home.id), undefined);
  assert.equal(threadHostChip(remote, 1, null, home.id), undefined);
});

test('the banner describes only the selected disconnected host', () => {
  assert.equal(offlineHostBanner(hosts, null), undefined);
  assert.equal(offlineHostBanner(hosts, home.id), undefined);
  assert.equal(offlineHostBanner(hosts, remote.id), remote);
  assert.equal(offlineHostBanner(hosts, spare.id), spare);
  assert.equal(offlineHostBanner(new Map([[remote.id, remote]]), remote.id), undefined);
  assert.equal(DICTS.ru.hostOfflineBanner(remote.name, remote.lastSeenAt, 2),
    '«Alpha Remote» офлайн с 07:05. Работающих тредов там: 2.');
  assert.equal(DICTS.ru.hostOfflineBanner(spare.name, spare.lastSeenAt, 0),
    '«Beta Spare» офлайн. Работающих тредов там: 0.');
  assert.equal(DICTS.en.hostOfflineBanner(remote.name, remote.lastSeenAt, 2),
    '“Alpha Remote” offline since 07:05. Threads working there: 2.');
});

test('counts include live needs, failed and working threads using the sidebar state', () => {
  const threads = [
    thread('legacy-needs', null, { hasPendingInteraction: true }),
    thread('home-working', home, { status: 'active' }),
    thread('remote-error', remote, { status: 'error' }),
    thread('remote-child', remote, { parentThreadId: 'remote-error', hasPendingInteraction: true }),
    thread('remote-working', remote, { status: 'starting' }),
    thread('remote-background', remote, { activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 1 } }),
    thread('remote-unread', remote, { isUnread: true }),
    thread('remote-closed', remote, { status: 'error' }),
    thread('remote-postponed', remote, { hasPendingInteraction: true }),
    thread('remote-archived-error', remote, { isArchived: true, status: 'error' }),
    thread('remote-archived-working', remote, { isArchived: true, status: 'active' }),
    thread('spare-draft', spare, { queuedWork: 'failed' }),
  ];
  const prefs = { ...DEFAULT_PREFS, closed: { 'remote-closed': 200 }, postponed: { 'remote-postponed': { at: 200, until: null } } };
  const counts = countHostThreads(threads, home.id, prefs, 1000);
  assert.equal(counts.totalAttention, 3);
  assert.deepEqual(counts.byHost, new Map([
    [home.id, { attention: 1, working: 1 }],
    [remote.id, { attention: 2, working: 2 }],
  ]));
});

test('applying the host scope before grouping limits every inbox section and the archive', () => {
  const projects = [{ id: 'p1', name: 'Visible' }, { id: 'p2', name: 'Hidden' }, { id: 'p3', name: 'Home only' }];
  const threads = [
    thread('wait-here', remote, { status: 'error' }), thread('wait-elsewhere', home, { status: 'error' }),
    thread('draft-here', remote, { queuedWork: 'waiting' }), thread('draft-elsewhere', home, { queuedWork: 'waiting' }),
    thread('work-here', remote, { status: 'active' }), thread('work-elsewhere', home, { status: 'active' }),
    thread('hidden-here', remote, { projectId: 'p2' }), thread('hidden-elsewhere', home, { projectId: 'p2' }),
    thread('archive-here', remote, { isArchived: true }), thread('archive-elsewhere', home, { isArchived: true }),
    thread('elsewhere', home, { projectId: 'p3' }),
  ];
  const scoped = scopeThreads(threads, remote.id, home.id);
  const sections = inboxSections(scoped, projects, { ...DEFAULT_PREFS, hiddenProjects: ['p2'] });
  assert.deepEqual(sections.waiting.map(({ thread }) => thread.id), ['wait-here']);
  assert.deepEqual(sections.drafts.map(({ thread }) => thread.id), ['draft-here']);
  assert.deepEqual(sections.working.map(({ thread }) => thread.id), ['work-here']);
  assert.deepEqual(sections.projects.map(({ project, count }) => [project.id, count]), [['p1', 3]]);
  assert.deepEqual(sections.hiddenProjects[0].rows.map(({ thread }) => thread.id), ['hidden-here']);
  assert.deepEqual(sections.archivedProjects[0].rows.map(({ thread }) => thread.id), ['archive-here']);
});

test('narrow places show the owner when that tells the machines apart', () => {
  const named = (...names) => names.map((name) => ({ name }));
  assert.equal(shortHostName('MacBook Air\u00a0— Alex', named('MacBook Air\u00a0— Alex', 'MacBook — Kim')), 'Alex');
  assert.equal(shortHostName('A — Иван', named('A — Иван', 'B — Иван')), 'A — Иван');
  assert.equal(shortHostName('A — Иван', named('A — Иван', 'Server')), 'A — Иван');
});

// Data-layer tests: server-time marks, snooze, per-field self-healing, prefs ops, cleanup.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../lib/model.ts';
import * as C from '../lib/contract.ts';

let seq = 0;
function thread(over = {}) {
  seq += 1;
  return {
    id: `x${seq}`, projectId: 'p1', parentThreadId: null, displayTitle: `Thread ${seq}`,
    status: 'idle', hasPendingInteraction: false, indicator: 'none', isUnread: false,
    isArchived: false, host: null, createdAt: 500, updatedAt: 1000, latestAttentionAt: 0, queuedWork: 'none',
    activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 0, planMode: 0 }, ...over,
  };
}
const P1 = { id: 'p1', name: 'Alpha' };
const base = M.DEFAULT_PREFS;

test('F1: «Закрыть» with a client clock behind the server still hides the thread', () => {
  const t = thread({ hasPendingInteraction: true, latestAttentionAt: 10_000 });
  const clientNow = 5_000;
  const next = M.closeThread(base, t, 'needs');
  assert.equal(next.closed[t.id], 10_000);
  assert.equal(M.threadState(t, undefined, next.closed[t.id], clientNow), 'done');
  const sections = M.inboxSections([t], [P1], next, '', new Set(), clientNow);
  assert.equal(sections.waiting.length, 0);
});

test('F1: «Позже» is stamped with the server attention time, not the client clock', () => {
  const t = thread({ hasPendingInteraction: true, latestAttentionAt: 10_000 });
  const next = M.postponeThread(base, t);
  assert.deepEqual(next.postponed[t.id], { at: 10_000, until: null });
  assert.equal(M.threadState(t, next.postponed[t.id], undefined, 5_000), 'postponed');
  // a new question moves latestAttentionAt past the mark
  assert.equal(M.threadState({ ...t, latestAttentionAt: 10_001 }, next.postponed[t.id], undefined, 5_000), 'needs');
});

test('«Закрыть» on an unread thread sets no mark; needs and failed do', () => {
  const unread = thread({ isUnread: true, latestAttentionAt: 50 });
  assert.deepEqual(M.closeThread(base, unread, 'unread').closed, {});
  const failed = thread({ status: 'error', latestAttentionAt: 60 });
  assert.equal(M.closeThread(base, failed, 'failed').closed[failed.id], 60);
  const needs = thread({ hasPendingInteraction: true, latestAttentionAt: 70 });
  assert.equal(M.closeThread(base, needs, 'needs').closed[needs.id], 70);
});

test('«Закрыть» drops the postpone mark', () => {
  const t = thread({ hasPendingInteraction: true, latestAttentionAt: 70 });
  const next = M.closeThread(M.postponeThread(base, t), t, 'needs');
  assert.deepEqual(next.postponed, {});
});

test('stopping counts as working', () => {
  assert.equal(M.threadState(thread({ status: 'stopping' }), undefined), 'working');
});

test('snooze: until expires, null never expires, new attention returns the thread', () => {
  const t = thread({ hasPendingInteraction: true, latestAttentionAt: 5 });
  const mark = { at: 5, until: 1000 };
  assert.equal(M.threadState(t, mark, undefined, 999), 'postponed');
  assert.equal(M.threadState(t, mark, undefined, 1000), 'needs');
  assert.equal(M.threadState(t, { at: 5, until: null }, undefined, 9e12), 'postponed');
  assert.equal(M.threadState({ ...t, latestAttentionAt: 6 }, { at: 5, until: null }, undefined, 0), 'needs');
});

test('postponed threads sit in waiting below the others and count there', () => {
  const a = thread({ hasPendingInteraction: true, latestAttentionAt: 5 });
  const b = thread({ hasPendingInteraction: true, latestAttentionAt: 5 });
  const prefs = { ...base, postponed: { [a.id]: { at: 5, until: null } } };
  const s = M.inboxSections([a, b], [P1], prefs, '', new Set(), 100);
  assert.deepEqual(s.waiting.map((i) => [i.thread.id, i.state]), [[b.id, 'needs'], [a.id, 'postponed']]);
});

test('drafts: only threads absent from waiting and working', () => {
  const waiting = thread({ hasPendingInteraction: true, queuedWork: 'waiting' });
  const working = thread({ status: 'active', queuedWork: 'waiting' });
  const quiet = thread({ queuedWork: 'waiting', updatedAt: 3 });
  const draft = thread({ updatedAt: 4 });
  const s = M.inboxSections([waiting, working, quiet, draft], [P1], base, '', new Set([draft.id]), 100);
  assert.deepEqual(s.drafts.map((i) => i.thread.id), [draft.id, quiet.id]);
  assert.deepEqual(s.waiting.map((i) => i.thread.id), [waiting.id]);
  assert.deepEqual(s.working.map((i) => i.thread.id), [working.id]);
});

test('old numeric postponed value becomes {at, until: null}', () => {
  const parsed = C.prefsSchema.parse({ ...base, postponed: { a: 5 } });
  assert.deepEqual(parsed.postponed.a, { at: 5, until: null });
  const healed = C.parsePrefs({ postponed: { a: 5, b: { at: 7, until: 9 } } }, () => {});
  assert.deepEqual(healed.postponed, { a: { at: 5, until: null }, b: { at: 7, until: 9 } });
});

test('parsePrefs: one broken field or key does not break the rest', () => {
  const warns = [];
  const healed = C.parsePrefs(
    {
      postponed: { good: { at: 1, until: null }, bad: 'x' },
      closed: 'oops',
      pinned: ['p1'],
      expanded: [1, 2],
      threadOrder: { p1: 'bad', p2: ['a'] },
      projectStyle: { p1: { icon: 5 }, p2: { color: '#fff' } },
    },
    (message) => warns.push(message),
  );
  assert.deepEqual(healed.postponed, { good: { at: 1, until: null } });
  assert.deepEqual(healed.closed, {});
  assert.deepEqual(healed.pinned, ['p1']);
  assert.deepEqual(healed.expanded, []);
  assert.deepEqual(healed.threadOrder, { p2: ['a'] });
  assert.deepEqual(healed.projectStyle, { p2: { color: '#fff' } });
  assert.ok(warns.length >= 1);
  for (const junk of [null, 'x', 5, ['a']]) assert.deepEqual(C.parsePrefs(junk, () => {}), base);
});

test('diffPrefs/applyOps: two clients changing different keys of one dictionary keep both', () => {
  const a = { ...base, postponed: { x: { at: 1, until: null } } };
  const b = { ...base, postponed: { y: { at: 2, until: null } } };
  const opsA = M.diffPrefs(base, a);
  const opsB = M.diffPrefs(base, b);
  const merged = M.applyOps(M.applyOps(base, opsA), opsB);
  assert.deepEqual(merged.postponed, { x: { at: 1, until: null }, y: { at: 2, until: null } });
});

test('diffPrefs/applyOps: delete a key, replace a list, round trip, no mutation', () => {
  const before = { ...base, postponed: { x: { at: 1, until: null }, y: { at: 2, until: 3 } }, pinned: ['a'], threadOrder: { p: ['1'] } };
  const after = { ...before, postponed: { y: before.postponed.y }, pinned: ['a', 'b'], projectStyle: { p: { icon: 'Bug' } } };
  const ops = M.diffPrefs(before, after);
  assert.deepEqual(ops.find((op) => op.field === 'postponed'), { field: 'postponed', key: 'x' });
  assert.deepEqual(ops.find((op) => op.field === 'pinned'), { field: 'pinned', value: ['a', 'b'] });
  assert.equal(ops.length, 3);
  const frozen = JSON.stringify(before);
  assert.deepEqual(M.applyOps(before, ops), after);
  assert.equal(JSON.stringify(before), frozen);
  assert.deepEqual(M.diffPrefs(after, after), []);
});

test('cleanupOps: drops marks of archived threads, expired postpones and overtaken close marks; keeps live ones and threads absent from the answer', () => {
  const prefs = {
    ...base,
    postponed: {
      gone: { at: 1, until: null }, arch: { at: 1, until: null }, fresh: { at: 1, until: null },
      expired: { at: 5, until: 100 }, live: { at: 5, until: null }, untouched: { at: 1, until: null },
    },
    closed: { gone: 1, arch: 1, fresh: 1, live: 5, other: 1 },
  };
  const found = new Map([
    ['arch', { archivedAt: 9, latestAttentionAt: 1 }],
    ['fresh', { archivedAt: null, latestAttentionAt: 2 }],
    ['expired', { archivedAt: null, latestAttentionAt: 5 }],
    ['live', { archivedAt: null, latestAttentionAt: 5 }],
  ]);
  const checked = ['gone', 'arch', 'fresh', 'expired', 'live']; // `untouched` and `other` were not checked
  const next = M.applyOps(prefs, M.cleanupOps(prefs, checked, found, 200));
  assert.deepEqual(Object.keys(next.postponed).sort(), ['fresh', 'gone', 'live', 'untouched']);
  assert.deepEqual(Object.keys(next.closed).sort(), ['gone', 'live', 'other']);
});

test('undoCloseThread: a second «Закрыть» then undo restores the first close mark', () => {
  const t = thread({ hasPendingInteraction: true, latestAttentionAt: 10 });
  const first = M.closeThread(base, t, 'needs');
  const t2 = { ...t, latestAttentionAt: 20 };
  const second = M.closeThread(first, t2, 'needs');
  assert.equal(second.closed[t.id], 20);
  const undone = M.undoCloseThread(second, t.id, undefined, first.closed[t.id]);
  assert.equal(undone.closed[t.id], 10);
  assert.equal(M.undoCloseThread(first, t.id, undefined, undefined).closed[t.id], undefined);
});

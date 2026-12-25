// UI logic that has no React in it: the single undo offer, «Позже» options, keyboard navigation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../lib/nav.ts';
import { UNDO_MS, createUndoStore } from '../lib/undo-store.ts';
import { DICTS, statusName } from '../lib/i18n.ts';
import { DEFAULT_PREFS, PROJECT_ICONS, PROJECT_SWATCHES } from '../lib/model.ts';

/** A manual clock: `advance` runs the timers that come due. */
function fakeScheduler() {
  let now = 1_000_000;
  let next = 1;
  const timers = new Map();
  return {
    scheduler: {
      now: () => now,
      setTimeout: (fn, ms) => {
        const id = next++;
        timers.set(id, { at: now + ms, fn });
        return id;
      },
      clearTimeout: (id) => timers.delete(id),
    },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (due === undefined) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = end;
    },
  };
}

test('undo: the offer lasts 8-10 s, then goes away', () => {
  assert.ok(UNDO_MS >= 8000 && UNDO_MS <= 10000);
  const clock = fakeScheduler();
  const store = createUndoStore(clock.scheduler);
  store.offer({ label: 'Closed', run: () => {} });
  clock.advance(UNDO_MS - 1);
  assert.equal(store.current()?.label, 'Closed');
  clock.advance(1);
  assert.equal(store.current(), null);
});

test('undo: runs once, clears the offer, and a late call does nothing', () => {
  const clock = fakeScheduler();
  const store = createUndoStore(clock.scheduler);
  let ran = 0;
  store.offer({ label: 'x', run: () => (ran += 1) });
  store.undo();
  store.undo();
  assert.equal(ran, 1);
  assert.equal(store.current(), null);
});

test('undo: a new offer replaces the old one and restarts the clock', () => {
  const clock = fakeScheduler();
  const store = createUndoStore(clock.scheduler);
  let first = 0;
  store.offer({ label: 'first', run: () => (first += 1) });
  clock.advance(UNDO_MS - 100);
  store.offer({ label: 'second', run: () => {} });
  clock.advance(UNDO_MS - 100);
  assert.equal(store.current()?.label, 'second');
  store.undo();
  assert.equal(first, 0);
});

test('undo: hover or focus stops the clock and the time that was left resumes', () => {
  const clock = fakeScheduler();
  const store = createUndoStore(clock.scheduler);
  store.offer({ label: 'x', run: () => {} });
  clock.advance(3000);
  store.hold('hover', true);
  clock.advance(60_000);
  assert.ok(store.current() !== null, 'held offer must stay');
  store.hold('focus', true);
  store.hold('hover', false);
  clock.advance(60_000);
  assert.ok(store.current() !== null, 'one source still holds');
  store.hold('focus', false);
  clock.advance(UNDO_MS - 3000 - 1);
  assert.ok(store.current() !== null, 'only the remaining time runs');
  clock.advance(1);
  assert.equal(store.current(), null);
});

test('undo: an offer made while held waits for the release, then gets the full time', () => {
  const clock = fakeScheduler();
  const store = createUndoStore(clock.scheduler);
  store.hold('hover', true);
  store.offer({ label: 'x', run: () => {} });
  clock.advance(UNDO_MS * 3);
  assert.ok(store.current() !== null);
  store.hold('hover', false);
  clock.advance(UNDO_MS - 1);
  assert.ok(store.current() !== null);
  clock.advance(1);
  assert.equal(store.current(), null);
});

test('undo: subscribers hear every change', () => {
  const clock = fakeScheduler();
  const store = createUndoStore(clock.scheduler);
  let heard = 0;
  const off = store.subscribe(() => (heard += 1));
  store.offer({ label: 'x', run: () => {} });
  store.undo();
  assert.equal(heard, 2);
  off();
  store.offer({ label: 'y', run: () => {} });
  assert.equal(heard, 2);
});

test('nextAfter: next waiting thread, wraps, skips nothing it should not', () => {
  assert.equal(N.nextAfter([], 'a'), null);
  assert.equal(N.nextAfter(['a', 'b', 'c'], 'a'), 'b');
  assert.equal(N.nextAfter(['a', 'b', 'c'], 'c'), 'a');
  assert.equal(N.nextAfter(['a', 'b', 'c'], null), 'a');
  assert.equal(N.nextAfter(['a', 'b', 'c'], 'zzz'), 'a');
  assert.equal(N.nextAfter(['a'], 'a'), null);
  assert.equal(N.nextAfter(['a'], 'b'), 'a');
});

test('list keys: arrows and J/K move, E closes, H postpones, others are left alone', () => {
  assert.equal(N.listKeyAction('ArrowDown'), 'next');
  assert.equal(N.listKeyAction('j'), 'next');
  assert.equal(N.listKeyAction('ArrowUp'), 'prev');
  assert.equal(N.listKeyAction('K'), 'prev');
  assert.equal(N.listKeyAction('e'), 'close');
  assert.equal(N.listKeyAction('h'), 'postpone');
  assert.equal(N.listKeyAction('Enter'), null);
  assert.equal(N.listKeyAction('Tab'), null);
  assert.equal(N.listKeyAction('x'), null);
});

test('list keys: a Russian layout works by the physical key', () => {
  assert.equal(N.listKeyAction('о', 'KeyJ'), 'next');
  assert.equal(N.listKeyAction('л', 'KeyK'), 'prev');
  assert.equal(N.listKeyAction('у', 'KeyE'), 'close');
  assert.equal(N.listKeyAction('р', 'KeyH'), 'postpone');
  assert.equal(N.listKeyAction('Р', 'KeyH'), 'postpone');
  assert.equal(N.listKeyAction('ч', 'KeyX'), null);
  assert.equal(N.listKeyAction('ArrowDown', 'ArrowDown'), 'next');
});

test('list keys: on a Latin layout the letter decides, not the physical key (Dvorak)', () => {
  assert.equal(N.listKeyAction('j', 'KeyC'), 'next');
  assert.equal(N.listKeyAction('e', 'KeyD'), 'close');
  assert.equal(N.listKeyAction('h', 'KeyJ'), 'postpone');
  assert.equal(N.listKeyAction('t', 'KeyK'), null);
  assert.equal(N.listKeyAction('.', 'KeyE'), null, 'punctuation is not a letter of another alphabet');
});

test('stepIndex: stays inside the list, enters from the matching end', () => {
  assert.equal(N.stepIndex(0, -1, 'next'), -1);
  assert.equal(N.stepIndex(3, -1, 'next'), 0);
  assert.equal(N.stepIndex(3, -1, 'prev'), 2);
  assert.equal(N.stepIndex(3, 0, 'prev'), 0);
  assert.equal(N.stepIndex(3, 2, 'next'), 2);
  assert.equal(N.stepIndex(3, 1, 'next'), 2);
  assert.equal(N.stepIndex(3, 1, 'prev'), 0);
});

test('neighborIndex: focus goes to the next row, else the previous, else nowhere', () => {
  assert.equal(N.neighborIndex(3, 0), 1);
  assert.equal(N.neighborIndex(3, 1), 2);
  assert.equal(N.neighborIndex(3, 2), 1);
  assert.equal(N.neighborIndex(1, 0), null);
});

test('isTypingTarget: inputs and editable areas keep their keys', () => {
  assert.equal(N.isTypingTarget({ tagName: 'INPUT' }), true);
  assert.equal(N.isTypingTarget({ tagName: 'textarea' }), true);
  assert.equal(N.isTypingTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(N.isTypingTarget({ tagName: 'A' }), false);
  assert.equal(N.isTypingTarget({ tagName: 'BUTTON' }), false);
  assert.equal(N.isTypingTarget(null), false);
});

test('dictionary names every project icon and colour in both languages', () => {
  for (const [lang, dict] of Object.entries(DICTS)) {
    for (const name of PROJECT_ICONS) assert.ok(dict.styleIconName(name), `${lang}: no name for icon ${name}`);
    for (const color of PROJECT_SWATCHES) assert.ok(dict.styleColorName(color), `${lang}: no name for colour ${color}`);
  }
});

test('«Позже» status labels exist in both languages', () => {
  for (const dict of Object.values(DICTS)) {
    for (const key of ['statePostponed', 'emptyInbox', 'undoPostponed']) {
      assert.equal(typeof dict[key], 'string', key);
    }
  }
});

test('row status has an accessible name in both languages, same precedence as the glyph', () => {
  for (const dict of Object.values(DICTS)) {
    const name = (state, draft = false, queued = 'none') => statusName(dict, state, draft, queued);
    assert.equal(name('needs', true, 'failed'), dict.stateNeeds);
    assert.equal(name('failed'), dict.stateFailed);
    assert.equal(name('working', true, 'failed'), dict.messageFailed);
    assert.equal(name('done', false, 'waiting'), dict.messageQueued);
    assert.equal(name('working'), dict.stateWorking);
    assert.equal(name('unread', true), dict.draft);
    assert.equal(name('unread'), dict.stateUnread);
    assert.equal(name('postponed'), dict.statePostponed);
    assert.equal(name('done'), null);
    for (const key of ['stateNeeds', 'stateFailed', 'stateWorking', 'stateUnread']) assert.ok(dict[key].length > 0, key);
  }
});

test('close then fast undo: markUnread waits for markRead', async () => {
  const { createThreadOps } = await import('../hooks/thread-ops.ts');
  const { undoStore } = await import('../lib/undo-store.ts');
  const log = [];
  let releaseRead;
  const sdk = { threads: {
    markRead: () => new Promise((resolve) => { log.push('read:start'); releaseRead = () => { log.push('read:end'); resolve(); }; }),
    markUnread: async () => { log.push('unread'); },
  } };
  const row = { id: 't', latestAttentionAt: 1, isUnread: true, status: 'idle', hasPendingInteraction: false, indicator: 'none', queuedWork: 'none', activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 0, planMode: 0 } };
  const ops = createThreadOps({ sdk, update() {}, thread: () => row, prefs: () => null, t: DICTS.en, report: (work) => { work.catch(() => {}); } });
  ops.close('t');
  undoStore.undo();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(log, ['read:start']);
  releaseRead();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(log, ['read:start', 'read:end', 'unread']);
});

const opsRow = (over = {}) => ({
  id: 't', latestAttentionAt: 1, isUnread: false, status: 'idle', hasPendingInteraction: false, indicator: 'none', queuedWork: 'none',
  activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 0 }, ...over,
});

/** Runs «Закрыть» on a postponed thread; returns what the user's data looks like after it. */
async function closePostponed(row) {
  const { createThreadOps } = await import('../hooks/thread-ops.ts');
  let prefs = { ...DEFAULT_PREFS, postponed: { t: { at: 1, until: null } } };
  const read = [];
  const sdk = { threads: { markRead: async ({ threadId }) => { read.push(threadId); } } };
  const ops = createThreadOps({ sdk, update: (change) => { prefs = change(prefs); }, thread: () => row, prefs: () => prefs, t: DICTS.en, report: () => {} });
  const offered = ops.canClose('t');
  ops.close('t');
  return { offered, read, postponed: Object.keys(prefs.postponed) };
}

test('close: a postponed thread that still waits for an answer is not closed', async () => {
  assert.deepEqual(await closePostponed(opsRow({ hasPendingInteraction: true })), { offered: false, read: [], postponed: ['t'] });
});

test('close: a postponed finished thread is closed', async () => {
  assert.deepEqual(await closePostponed(opsRow({ isUnread: true })), { offered: true, read: ['t'], postponed: [] });
});

test('a failed action shows an error toast with the reason, in the user\'s language', async () => {
  const { reportFailure } = await import('../hooks/thread-ops.ts');
  const { toast } = await import('sonner');
  const errors = () => toast.getHistory().filter((item) => item.type === 'error').map((item) => item.title);
  reportFailure(DICTS.ru, Promise.resolve());
  reportFailure(DICTS.ru, Promise.reject(new Error('host is offline')));
  reportFailure(DICTS.en, Promise.reject('timeout'));
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(errors(), ['Не получилось: host is offline', 'Action failed: timeout']);
});

test('a failed rename reopens the field with the typed text, but never over a newer edit', async () => {
  const { renameAfterFailure } = await import('../lib/model.ts');
  assert.deepEqual(renameAfterFailure(null, 't1', 'My title'), { threadId: 't1', text: 'My title', reopened: true });
  const newer = { threadId: 't2', text: 'Other', reopened: false };
  assert.equal(renameAfterFailure(newer, 't1', 'My title'), newer);
});

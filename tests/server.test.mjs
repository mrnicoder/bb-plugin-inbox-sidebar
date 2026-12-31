// Server tests against a fake `bb`: in-memory kv with latency, events, cron, thread list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import plugin from '../server.ts';
import { prefsOpSchema, settingsPatchSchema } from '../lib/contract.ts';
import { DEFAULT_PREFS, LIMIT_DEFAULTS, SECTION_COLLAPSED_DEFAULTS, SECTION_IDS, collapsedKey } from '../lib/model.ts';

const entry = (at, until = null) => ({ at, until });

async function boot({ stored, threads = [], turnEvents = [] } = {}) {
  const kv = new Map();
  if (stored !== undefined) kv.set('prefs', stored);
  const tick = () => new Promise((resolve) => setTimeout(resolve, 2));
  const w = { warns: [], handlers: {}, events: {}, schedules: {}, listCalls: [], invalidations: [], settings: undefined, cli: undefined, kv, unread: [] };
  const bb = {
    pluginId: 'inbox-sidebar',
    log: { debug() {}, info() {}, warn: (m) => w.warns.push(m), error() {} },
    storage: {
      kv: {
        async get(key) { await tick(); const v = kv.get(key); return v === undefined ? undefined : structuredClone(v); },
        async set(key, value) { await tick(); kv.set(key, structuredClone(value)); },
        async delete(key) { kv.delete(key); },
        async list() { return [...kv.keys()]; },
      },
    },
    rpc: {
      register(_contract, handlers) { Object.assign(w.handlers, handlers); },
      experimental_invalidate(tags) { w.invalidations.push(tags); },
    },
    settings: {
      define(descriptors) {
        w.settings = descriptors;
        // Like bb: each value goes through the descriptor's schema; a bad one rejects with its message, `null` unsets.
        w.stored = {};
        return {
          get: async () => ({ ...Object.fromEntries(Object.entries(descriptors).map(([key, { default: value }]) => [key, value])), language: 'en', ...w.stored }),
          async experimental_set(values) {
            for (const [key, value] of Object.entries(values)) {
              const result = value === null ? undefined : descriptors[key].experimental_schema?.['~standard'].validate(value);
              if (result?.issues) throw new Error(result.issues.map((i) => i.message).join('; '));
            }
            for (const [key, value] of Object.entries(values)) {
              if (value === null) delete w.stored[key]; else w.stored[key] = value;
            }
            return { ...w.stored };
          },
        };
      },
    },
    cli: { register(def) { w.cli = def; } },
    events: { on(name, handler) { (w.events[name] ??= []).push(handler); } },
    background: { schedule(name, cron, fn) { w.schedules[name] = { cron, fn }; } },
    sdk: {
      threads: {
        // Like bb: `archived: true` lists only archived threads, otherwise only live ones; hidden ones need `includeHidden`.
        async list(args) {
          // The background tracker's startup scan (no `threadIds`) sees no threads here; tests/background.test.mjs covers it.
          if (args.threadIds === undefined) return [];
          w.listCalls.push(args);
          return threads.filter(
            (t) => args.threadIds.includes(t.id) && (t.archivedAt !== null) === (args.archived === true) && (args.includeHidden === true || t.isHidden !== true),
          );
        },
        async markUnread({ threadId }) { w.unread.push(threadId); },
        events: {
          // Like bb: newest first with `desc`, only the asked types.
          async list({ threadId, types, order, limit }) {
            const own = turnEvents.filter((event) => event.threadId === threadId && types.includes(event.type));
            return (order === 'desc' ? own.reverse() : own).slice(0, Number(limit));
          },
        },
      },
    },
    onDispose() {},
  };
  await plugin(bb);
  w.emit = (name, id) => Promise.all((w.events[name] ?? []).map((h) => h({ thread: { id } })));
  /** A thread went idle, with the thread fields bb sends. */
  w.idle = (thread) => Promise.all(w.events['thread.idle'].map((h) => h({ thread: { parentThreadId: 'boss', archivedAt: null, visibility: 'visible', status: 'idle', ...thread }, lastAssistantText: null })));
  w.get = () => w.handlers.prefs_get(null);
  w.patch = (ops) => w.handlers.prefs_patch(ops);
  return w;
}

test('contract: prefs_get, prefs_patch, settings_set, background_get, server_stop; no whole-object prefs_set', async () => {
  const w = await boot();
  assert.deepEqual(Object.keys(w.handlers).sort(), ['background_get', 'peer_act', 'peer_get', 'peer_open', 'peer_prefs_patch', 'peer_refresh', 'pending_take', 'prefs_get', 'prefs_patch', 'server_stop', 'settings_set']);
});

test('broken stored prefs: the sidebar still gets every healthy part, a warning is logged', async () => {
  const w = await boot({ stored: { pinned: ['p1'], closed: 'oops', postponed: { a: 5, b: 'x' } } });
  const prefs = await w.get();
  assert.deepEqual(prefs.pinned, ['p1']);
  assert.deepEqual(prefs.closed, {});
  assert.deepEqual(prefs.postponed, { a: entry(5) });
  assert.ok(w.warns.length >= 1);
});

test('two parallel patches on different keys of one dictionary both land', async () => {
  const w = await boot();
  await Promise.all([
    w.patch([{ field: 'postponed', key: 'a', value: entry(1) }]),
    w.patch([{ field: 'postponed', key: 'b', value: entry(2) }]),
    w.patch([{ field: 'closed', key: 'c', value: 3 }]),
  ]);
  const prefs = await w.get();
  assert.deepEqual(prefs.postponed, { a: entry(1), b: entry(2) });
  assert.deepEqual(prefs.closed, { c: 3 });
  assert.ok(w.invalidations.length >= 1);
});

test('patch deletes a key when value is absent and replaces a list', async () => {
  const w = await boot({ stored: { ...DEFAULT_PREFS, postponed: { a: entry(1), b: entry(2) } } });
  const prefs = await w.patch([{ field: 'postponed', key: 'a' }, { field: 'pinned', value: ['p'] }]);
  assert.deepEqual(prefs.postponed, { b: entry(2) });
  assert.deepEqual(prefs.pinned, ['p']);
});

test('patch does not clean marks and does not ask for threads', async () => {
  const w = await boot({ stored: { ...DEFAULT_PREFS, closed: { stale: 1 } } });
  const prefs = await w.patch([{ field: 'closed', key: 'n', value: 2 }]);
  assert.deepEqual(prefs.closed, { stale: 1, n: 2 });
  assert.equal(w.listCalls.length, 0);
});

test('thread.deleted drops both marks; thread.active drops only «Позже»; thread.archived keeps both (undo of archive)', async () => {
  const w = await boot({
    stored: { ...DEFAULT_PREFS, postponed: { a: entry(1), d: entry(1), r: entry(1) }, closed: { a: 1, d: 1, r: 1 } },
  });
  await w.emit('thread.archived', 'a');
  await w.emit('thread.deleted', 'd');
  await w.emit('thread.active', 'r');
  const prefs = await w.get();
  assert.deepEqual(Object.keys(prefs.postponed), ['a']);
  assert.deepEqual(Object.keys(prefs.closed).sort(), ['a', 'r']);
});

const ended = (threadId, status) => ({ threadId, type: 'turn/completed', data: { status } });
const stopped = (threadId) => ({ threadId, type: 'system/thread/interrupted', data: { reason: 'manual-stop' } });

test('a child thread that finishes becomes unread; a root, hidden, archived or stopped one is left alone', async () => {
  const w = await boot({ turnEvents: ['kid', 'root', 'hidden', 'archived'].map((id) => ended(id, 'completed')).concat(
    ended('cut', 'completed'), stopped('cut'), ended('cut', 'interrupted'), // stopped in its second turn
    ended('early', 'completed'), stopped('early'), // stopped before its second turn began
    stopped('resumed'), ended('resumed', 'interrupted'), ended('resumed', 'completed'),
  ) });
  assert.deepEqual(w.unread, []); // a start of the plugin marks nothing
  await w.idle({ id: 'root', parentThreadId: null });
  await w.idle({ id: 'hidden', visibility: 'hidden' });
  await w.idle({ id: 'archived', archivedAt: 5 });
  for (const id of ['cut', 'early', 'never-ran']) await w.idle({ id });
  assert.deepEqual(w.unread, []);
  await w.idle({ id: 'kid' });
  await w.idle({ id: 'resumed' });
  assert.deepEqual(w.unread, ['kid', 'resumed']);
});

test('a failed child is not marked: its error shows by itself', async () => {
  const w = await boot({ turnEvents: [ended('kid', 'failed')] });
  await Promise.all((w.events['thread.failed'] ?? []).map((h) => h({ thread: { id: 'kid', parentThreadId: 'boss' }, error: 'x' })));
  assert.deepEqual(w.unread, []);
});

test('a finished child loses its old «Закрыть» mark, which would hide the unread one', async () => {
  const w = await boot({ stored: { ...DEFAULT_PREFS, closed: { kid: 1, other: 1 } }, turnEvents: [ended('kid', 'completed')] });
  await w.idle({ id: 'kid' });
  assert.deepEqual((await w.get()).closed, { other: 1 });
});

test('childThreadsUnread: on by default, bilingual, resettable; off leaves finished children and their marks alone', async () => {
  const w = await boot({ stored: { ...DEFAULT_PREFS, closed: { kid: 1 } }, turnEvents: [ended('kid', 'completed')] });
  const setting = w.settings.childThreadsUnread;
  assert.deepEqual([setting.type, setting.default], ['boolean', true]);
  assert.match(setting.label, /child threads.* \/ .*дочерние треды/);
  await w.handlers.settings_set({ childThreadsUnread: false });
  await w.idle({ id: 'kid' });
  assert.deepEqual([w.unread, (await w.get()).closed], [[], { kid: 1 }]);
  await w.handlers.settings_set({ childThreadsUnread: null });
  await w.idle({ id: 'kid' });
  assert.deepEqual(w.unread, ['kid']);
  assert.ok(settingsPatchSchema.safeParse({ childThreadsUnread: true }).success);
  assert.ok(!settingsPatchSchema.safeParse({ childThreadsUnread: 'yes' }).success);
});

test('events and patches share one queue: no lost update', async () => {
  const w = await boot({ stored: { ...DEFAULT_PREFS, postponed: { a: entry(1) } } });
  await Promise.all([w.emit('thread.deleted', 'a'), w.patch([{ field: 'postponed', key: 'b', value: entry(2) }])]);
  assert.deepEqual((await w.get()).postponed, { b: entry(2) });
});

test('cron: daily, batches of 200, drops archived marks, expired postpones and overtaken close marks, keeps threads missing from the answer', async () => {
  const postponed = { archived: entry(1), fresh: entry(1), expired: entry(5, 10), live: entry(5) };
  const closed = { archived: 1, fresh: 1, live: 5 };
  for (let i = 0; i < 450; i += 1) postponed[`gone${i}`] = entry(1);
  const threads = [
    { id: 'archived', archivedAt: 9, latestAttentionAt: 1 },
    { id: 'fresh', archivedAt: null, latestAttentionAt: 2 },
    { id: 'expired', archivedAt: null, latestAttentionAt: 5 },
    { id: 'live', archivedAt: null, latestAttentionAt: 5 },
  ];
  const w = await boot({ stored: { ...DEFAULT_PREFS, postponed, closed }, threads });
  const jobs = Object.values(w.schedules);
  assert.equal(jobs.length, 1);
  assert.match(jobs[0].cron, /^\S+ \S+ \S+ \S+ \S+$/);
  await jobs[0].fn();
  // Live and archived threads are asked separately: 454 ids = 3 batches, twice.
  assert.deepEqual(w.listCalls.map((c) => c.threadIds.length).sort((a, b) => b - a), [200, 200, 200, 200, 54, 54]);
  const prefs = await w.get();
  assert.deepEqual(Object.keys(prefs.postponed).filter((k) => !k.startsWith('gone')), ['fresh', 'live']);
  assert.equal(Object.keys(prefs.postponed).filter((k) => k.startsWith('gone')).length, 450);
  assert.deepEqual(Object.keys(prefs.closed), ['live']);
});

test('cron: marks of archived and hidden threads are cleared; a hidden live thread keeps a current mark', async () => {
  const threads = [
    { id: 'arch', archivedAt: 9, isHidden: false, latestAttentionAt: 1 },
    { id: 'archHidden', archivedAt: 9, isHidden: true, latestAttentionAt: 1 },
    { id: 'hiddenOld', archivedAt: null, isHidden: true, latestAttentionAt: 7 },
    { id: 'hiddenLive', archivedAt: null, isHidden: true, latestAttentionAt: 1 },
  ];
  const stored = {
    ...DEFAULT_PREFS,
    postponed: { arch: entry(1), archHidden: entry(1), hiddenOld: entry(1), hiddenLive: entry(1), missing: entry(1) },
    closed: { arch: 1, archHidden: 1 },
  };
  const w = await boot({ stored, threads });
  await Object.values(w.schedules)[0].fn();
  const prefs = await w.get();
  assert.deepEqual(Object.keys(prefs.postponed).sort(), ['hiddenLive', 'hiddenOld', 'missing']);
  assert.deepEqual(prefs.closed, {});
});

test('CLI: reset restores defaults', async () => {
  const w = await boot({ stored: { ...DEFAULT_PREFS, pinned: ['p'], closed: { a: 1 } } });
  assert.ok(w.cli.commands.some((c) => c.name === 'reset'));
  const out = await w.cli.run(['reset'], {});
  assert.equal(out.exitCode, 0);
  assert.deepEqual(await w.get(), DEFAULT_PREFS);
});

test('CLI: export works on broken stored prefs', async () => {
  const w = await boot({ stored: { pinned: 7, closed: { a: 1 } } });
  const out = await w.cli.run(['export'], {});
  assert.equal(out.exitCode, 0);
  assert.deepEqual(JSON.parse(out.stdout).closed, { a: 1 });
});

test('Language setting label and description are bilingual', async () => {
  const w = await boot();
  assert.match(w.settings.language.label, /Language/);
  assert.match(w.settings.language.label, /Язык/);
  assert.match(w.settings.language.description, /[А-Яа-я]/);
  assert.match(w.settings.language.description, /language/i);
});

test('Limit settings: number type, defaults from the model, bilingual labels', async () => {
  const w = await boot();
  for (const key of ['projectVisible', 'waitingVisible', 'workingVisible', 'sectionVisible', 'moreStep', 'recentVisible']) {
    assert.equal(w.settings[key].type, 'number');
    assert.equal(w.settings[key].default, LIMIT_DEFAULTS[key]);
    assert.match(w.settings[key].label, /[А-Яа-я]/);
    assert.match(w.settings[key].label, /[A-Za-z]/);
  }
});

test('every section has a boolean «<id>Collapsed» setting: default, bilingual, settable and resettable', async () => {
  const w = await boot();
  assert.deepEqual(SECTION_COLLAPSED_DEFAULTS, { waiting: false, drafts: false, working: false, servers: false, recent: true, projects: false, hidden: true });
  for (const id of SECTION_IDS) {
    const key = collapsedKey(id);
    assert.equal(key, `${id}Collapsed`);
    assert.equal(w.settings[key].type, 'boolean', key);
    assert.equal(w.settings[key].default, SECTION_COLLAPSED_DEFAULTS[id], key);
    assert.match(w.settings[key].label, /[А-Яа-я]/, key);
    assert.match(w.settings[key].label, /[A-Za-z]/, key);
    await w.handlers.settings_set({ [key]: !SECTION_COLLAPSED_DEFAULTS[id] });
    assert.equal(w.stored[key], !SECTION_COLLAPSED_DEFAULTS[id], key);
    await w.handlers.settings_set({ [key]: null });
    assert.equal(w.stored[key], undefined, key);
    assert.ok(!settingsPatchSchema.safeParse({ [key]: 'yes' }).success, key);
    assert.ok(settingsPatchSchema.safeParse({ [key]: true }).success && settingsPatchSchema.safeParse({ [key]: null }).success, key);
  }
  await assert.rejects(() => w.handlers.settings_set({ recentVisible: 0 }), /./);
  await w.handlers.settings_set({ recentVisible: 200 });
  assert.equal(w.stored.recentVisible, 200);
});

test('highlightCurrentProject: a boolean setting, on by default, bilingual, settable and resettable', async () => {
  const w = await boot();
  const setting = w.settings.highlightCurrentProject;
  assert.equal(setting.type, 'boolean');
  assert.equal(setting.default, true);
  assert.match(setting.label, /Highlight the current project \/ Подсвечивать текущий проект/);
  await w.handlers.settings_set({ highlightCurrentProject: false });
  assert.deepEqual(w.stored, { highlightCurrentProject: false });
  await w.handlers.settings_set({ highlightCurrentProject: null });
  assert.deepEqual(w.stored, {});
  assert.ok(settingsPatchSchema.safeParse({ highlightCurrentProject: true }).success);
  assert.ok(!settingsPatchSchema.safeParse({ highlightCurrentProject: 'yes' }).success);
});

test('highlightCurrentThread: a boolean setting, on by default, bilingual, settable and resettable', async () => {
  const w = await boot();
  const setting = w.settings.highlightCurrentThread;
  assert.equal(setting.type, 'boolean');
  assert.equal(setting.default, true);
  assert.match(setting.label, /Highlight the open thread \/ Подсвечивать открытый тред/);
  await w.handlers.settings_set({ highlightCurrentThread: false });
  assert.deepEqual(w.stored, { highlightCurrentThread: false });
  await w.handlers.settings_set({ highlightCurrentThread: null });
  assert.deepEqual(w.stored, {});
  assert.ok(settingsPatchSchema.safeParse({ highlightCurrentThread: true }).success);
  assert.ok(!settingsPatchSchema.safeParse({ highlightCurrentThread: 'yes' }).success);
});

test('highlightStrength: soft, normal or strong, normal by default, bilingual, settable and resettable', async () => {
  const w = await boot();
  const setting = w.settings.highlightStrength;
  assert.deepEqual([setting.type, setting.default, setting.options], ['select', 'normal', ['soft', 'normal', 'strong']]);
  assert.match(setting.label, /Project highlight strength \/ Яркость подсветки проекта/);
  await w.handlers.settings_set({ highlightStrength: 'strong' });
  assert.deepEqual(w.stored, { highlightStrength: 'strong' });
  await w.handlers.settings_set({ highlightStrength: null });
  assert.deepEqual(w.stored, {});
  assert.ok(settingsPatchSchema.safeParse({ highlightStrength: 'soft' }).success);
  assert.ok(!settingsPatchSchema.safeParse({ highlightStrength: 'max' }).success);
});

test('threadHighlightStrength: its own select, normal by default whatever the project strength is, settable and resettable', async () => {
  const w = await boot();
  const setting = w.settings.threadHighlightStrength;
  assert.deepEqual([setting.type, setting.default, setting.options], ['select', 'normal', ['soft', 'normal', 'strong']]);
  assert.match(setting.label, /Thread highlight strength \/ Яркость подсветки треда/);
  await w.handlers.settings_set({ highlightStrength: 'strong' });
  await w.handlers.settings_set({ threadHighlightStrength: 'soft' });
  assert.deepEqual(w.stored, { highlightStrength: 'strong', threadHighlightStrength: 'soft' });
  await w.handlers.settings_set({ threadHighlightStrength: null });
  assert.deepEqual(w.stored, { highlightStrength: 'strong' });
  assert.ok(settingsPatchSchema.safeParse({ threadHighlightStrength: 'soft' }).success);
  assert.ok(!settingsPatchSchema.safeParse({ threadHighlightStrength: 'max' }).success);
});

test('highlightStripe: a boolean setting, on by default, bilingual, settable and resettable', async () => {
  const w = await boot();
  const setting = w.settings.highlightStripe;
  assert.deepEqual([setting.type, setting.default], ['boolean', true]);
  assert.match(setting.label, /Stripe on the open thread \/ Полоса слева у открытого треда/);
  await w.handlers.settings_set({ highlightStripe: false });
  assert.deepEqual(w.stored, { highlightStripe: false });
  await w.handlers.settings_set({ highlightStripe: null });
  assert.deepEqual(w.stored, {});
  assert.ok(settingsPatchSchema.safeParse({ highlightStripe: true }).success);
  assert.ok(!settingsPatchSchema.safeParse({ highlightStripe: 'yes' }).success);
});

test('section order, hidden sections and provider icons: stored by patches, kept by export and import, cleared by reset', async () => {
  const mine = { sectionOrder: ['projects', 'waiting'], hiddenSections: ['servers'], providerIcons: { codex: 'openai-api' } };
  const pick = ({ sectionOrder, hiddenSections, providerIcons }) => ({ sectionOrder, hiddenSections, providerIcons });
  const w = await boot();
  await w.patch(prefsOpSchema.array().parse([
    { field: 'sectionOrder', value: mine.sectionOrder }, { field: 'hiddenSections', value: mine.hiddenSections },
    { field: 'providerIcons', key: 'codex', value: 'openai-api' }, { field: 'providerIcons', key: 'gone', value: 'grok' },
  ]));
  await w.patch([{ field: 'providerIcons', key: 'gone' }]);
  assert.deepEqual(pick(await w.get()), mine);
  const file = join(await mkdtemp(join(tmpdir(), 'inbox-sidebar-')), 'mine.json');
  assert.equal((await w.cli.run(['export', file], {})).exitCode, 0);
  await w.cli.run(['reset'], {});
  assert.deepEqual(await w.get(), DEFAULT_PREFS);
  assert.equal((await w.cli.run(['import', file], {})).exitCode, 0);
  assert.deepEqual(pick(await w.get()), mine);
});

test('coloredProviderIcons: a boolean setting, on by default, bilingual, settable and resettable', async () => {
  const w = await boot();
  const setting = w.settings.coloredProviderIcons;
  assert.equal(setting.type, 'boolean');
  assert.equal(setting.default, true);
  assert.match(setting.label, /Updated provider icons \/ Обновлённые иконки провайдеров/);
  await w.handlers.settings_set({ coloredProviderIcons: false });
  assert.deepEqual(w.stored, { coloredProviderIcons: false });
  await w.handlers.settings_set({ coloredProviderIcons: null });
  assert.deepEqual(w.stored, {});
  assert.ok(settingsPatchSchema.safeParse({ coloredProviderIcons: true }).success);
  assert.ok(!settingsPatchSchema.safeParse({ coloredProviderIcons: 'yes' }).success);
});

test('settings_set: writes values, null resets, a value out of range or not an integer is rejected', async () => {
  const w = await boot();
  await w.handlers.settings_set({ projectVisible: 5, moreStep: 20 });
  assert.deepEqual(w.stored, { projectVisible: 5, moreStep: 20 });
  await w.handlers.settings_set({ projectVisible: null, language: 'ru' });
  assert.deepEqual(w.stored, { moreStep: 20, language: 'ru' });
  await w.handlers.settings_set({ projectVisible: 0, sectionVisible: 200 });
  assert.equal(w.stored.projectVisible, 0);
  for (const bad of [{ projectVisible: 51 }, { projectVisible: -1 }, { sectionVisible: 0 }, { moreStep: 201 }, { moreStep: 2.5 }]) {
    await assert.rejects(() => w.handlers.settings_set(bad), /./, JSON.stringify(bad));
  }
  assert.equal(w.stored.sectionVisible, 200);
  assert.equal(w.stored.moreStep, 20);
});

test('waitingVisible and workingVisible: 10 by default, 1–200, stored and reset apart from each other and from sectionVisible', async () => {
  const w = await boot();
  assert.match(w.settings.waitingVisible.label, /^Rows in Waiting for you \/ Строк в «Ждут тебя»$/);
  assert.match(w.settings.workingVisible.label, /^Rows in Working \/ Строк в «Работают»$/);
  assert.match(w.settings.sectionVisible.label, /^Rows in other sections \/ Строк в остальных разделах$/);
  await w.handlers.settings_set({ waitingVisible: 1, workingVisible: 200, sectionVisible: 7 });
  assert.deepEqual(w.stored, { waitingVisible: 1, workingVisible: 200, sectionVisible: 7 });
  for (const key of ['waitingVisible', 'workingVisible']) {
    assert.equal(w.settings[key].default, 10);
    for (const bad of [0, 201, 2.5]) await assert.rejects(() => w.handlers.settings_set({ [key]: bad }), /./, `${key} ${bad}`);
  }
  await w.handlers.settings_set({ waitingVisible: null });
  assert.deepEqual(w.stored, { workingVisible: 200, sectionVisible: 7 });
});

test('settings_set input schema: partial patch, null resets, range and integer enforced', () => {
  const ok = (v) => settingsPatchSchema.safeParse(v).success;
  assert.ok(ok({}) && ok({ projectVisible: 0 }) && ok({ moreStep: null, language: 'auto' }));
  assert.ok(!ok({ projectVisible: 51 }) && !ok({ sectionVisible: 0 }) && !ok({ moreStep: 1.5 }) && !ok({ language: 'de' }));
});

test('CLI: import accepts a file exported by the old version (postponed as bare numbers)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'inbox-sidebar-'));
  const file = join(dir, 'old.json');
  await writeFile(file, JSON.stringify({ postponed: { a: 5 }, closed: { b: 7 }, pinned: ['p'], hiddenProjects: [], expanded: [], projectStyle: {}, projectOrder: [], threadOrder: {} }));
  const w = await boot();
  const out = await w.cli.run(['import', file], {});
  assert.equal(out.exitCode, 0);
  const prefs = await w.get();
  assert.deepEqual(prefs.postponed, { a: entry(5) });
  assert.deepEqual(prefs.closed, { b: 7 });
});

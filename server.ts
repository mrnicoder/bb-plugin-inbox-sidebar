// bb-plugin-inbox-sidebar — backend: one small KV-backed preferences store.
// Postponed threads, pinned and expanded projects, project icons/colours, section order and provider icons
// live in bb.storage.kv, so every device sees the same sidebar.
// Every write (RPC patch, CLI, thread events, daily cleanup) goes through one promise queue:
// read the stored copy, apply the change, write it back. One server process, so nothing else writes between.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { trackBackground } from "./background-server.ts";
import { trackPeer } from "./peer-server.ts";
import { limitSchema, openTargetSchema, parsePrefs, prefsOpSchema, prefsSchema, rpcContract } from "./lib/contract.ts";
import { DICTS, LANGUAGE_SETTINGS, resolveLanguage } from "./lib/i18n.ts";
import { DEFAULT_PREFS, HIGHLIGHT_STRENGTHS, LIMIT_DEFAULTS, SECTION_COLLAPSED_DEFAULTS, SECTION_IDS, SECTION_TITLE_KEYS, applyOps, collapsedKey, cleanupOps } from "./lib/model.ts";
import type { PrefsOp, SidebarPrefs, ThreadMarkInfo } from "./lib/model.ts";

const KEY = "prefs";
/** `threads.list` takes at most 200 ids per call. */
const LIST_BATCH = 200;
/** Daily, 04:00 server time. */
const CLEANUP_CRON = "0 4 * * *";

export default async function plugin(bb: BbPluginApi) {
  async function read(): Promise<SidebarPrefs> {
    return parsePrefs(await bb.storage.kv.get<unknown>(KEY), (message) => bb.log.warn(message));
  }

  async function write(next: SidebarPrefs): Promise<SidebarPrefs> {
    await bb.storage.kv.set(KEY, next);
    bb.rpc.experimental_invalidate(["prefs"]);
    return next;
  }

  let tail: Promise<unknown> = Promise.resolve();
  function serial<T>(job: () => Promise<T>): Promise<T> {
    const result = tail.then(job);
    // The caller still gets a failed job's rejection through `result`; the queue itself must outlive it.
    tail = result.catch(() => undefined); // ub-allow: queue survives a failed job, the rejection reaches the caller via `result`
    return result;
  }

  /** Builds ops from the stored copy inside the queue and applies them; no ops, no write. */
  function patchWith(build: (prefs: SidebarPrefs) => readonly PrefsOp[]): Promise<SidebarPrefs> {
    return serial(async () => {
      const current = await read();
      const ops = build(current);
      return ops.length === 0 ? current : write(applyOps(current, ops));
    });
  }

  const dropMarks = (id: string, fields: readonly ("postponed" | "closed")[]) =>
    patchWith((prefs) =>
      fields.flatMap((field): PrefsOp[] => (Object.hasOwn(prefs[field], id) ? [{ field, key: id }] : [])),
    );

  const background = trackBackground(bb);
  const peer = trackPeer(bb);

  // Declared here so bb shows it in the plugin's settings; the app reads them with `useSettings()` and writes through the `settings_set` RPC.
  // The settings schema has one string per field, so label and description carry both languages.
  const settings = bb.settings.define({
    language: {
      type: "select",
      label: "Language / Язык",
      description:
        "Interface language. Auto follows the browser language: Russian for ru, English otherwise. / Язык интерфейса. «Auto» берёт язык браузера: русский для ru, иначе английский.",
      options: [...LANGUAGE_SETTINGS],
      experimental_optionLabels: { auto: "Auto", en: "English", ru: "Русский" },
      default: "auto",
    },
    projectVisible: {
      type: "number",
      label: "Threads in an open project / Тредов в открытом проекте",
      description:
        "Quiet (done) threads an expanded project shows before «More», 0–50; the archive uses the same limit. / Спокойных (done) тредов в раскрытом проекте до «Ещё», 0–50; в архиве лимит тот же.",
      experimental_schema: limitSchema("projectVisible"),
      default: LIMIT_DEFAULTS.projectVisible,
    },
    highlightCurrentProject: {
      type: "boolean",
      label: `${DICTS.en.settingsHighlightProject} / ${DICTS.ru.settingsHighlightProject}`,
      description: `${DICTS.en.settingsHighlightProjectHint} / ${DICTS.ru.settingsHighlightProjectHint}`,
      default: true,
    },
    highlightCurrentThread: {
      type: "boolean",
      label: `${DICTS.en.settingsHighlightThread} / ${DICTS.ru.settingsHighlightThread}`,
      description: `${DICTS.en.settingsHighlightThreadHint} / ${DICTS.ru.settingsHighlightThreadHint}`,
      default: true,
    },
    highlightStripe: {
      type: "boolean",
      label: `${DICTS.en.settingsHighlightStripe} / ${DICTS.ru.settingsHighlightStripe}`,
      description: `${DICTS.en.settingsHighlightStripeHint} / ${DICTS.ru.settingsHighlightStripeHint}`,
      default: true,
    },
    highlightStrength: {
      type: "select",
      label: `${DICTS.en.settingsHighlightStrength} / ${DICTS.ru.settingsHighlightStrength}`,
      description: `${DICTS.en.settingsHighlightStrengthHint} / ${DICTS.ru.settingsHighlightStrengthHint}`,
      options: [...HIGHLIGHT_STRENGTHS],
      experimental_optionLabels: Object.fromEntries(
        HIGHLIGHT_STRENGTHS.map((value) => [value, `${DICTS.en.settingsStrength(value)} / ${DICTS.ru.settingsStrength(value)}`]),
      ),
      default: "normal",
    },
    threadHighlightStrength: {
      type: "select",
      label: `${DICTS.en.settingsThreadHighlightStrength} / ${DICTS.ru.settingsThreadHighlightStrength}`,
      description: `${DICTS.en.settingsThreadHighlightStrengthHint} / ${DICTS.ru.settingsThreadHighlightStrengthHint}`,
      options: [...HIGHLIGHT_STRENGTHS],
      experimental_optionLabels: Object.fromEntries(
        HIGHLIGHT_STRENGTHS.map((value) => [value, `${DICTS.en.settingsStrength(value)} / ${DICTS.ru.settingsStrength(value)}`]),
      ),
      default: "normal",
    },
    coloredProviderIcons: {
      type: "boolean",
      label: `${DICTS.en.settingsProviderIcons} / ${DICTS.ru.settingsProviderIcons}`,
      description: `${DICTS.en.settingsProviderIconsHint} / ${DICTS.ru.settingsProviderIconsHint}`,
      default: true,
    },
    waitingVisible: {
      type: "number",
      label: "Rows in Waiting for you / Строк в «Ждут тебя»",
      description: "Rows the Waiting for you section shows before «More», 1–200. / Сколько строк показывать в «Ждут тебя» до «Ещё», 1–200.",
      experimental_schema: limitSchema("waitingVisible"),
      default: LIMIT_DEFAULTS.waitingVisible,
    },
    workingVisible: {
      type: "number",
      label: "Rows in Working / Строк в «Работают»",
      description: "Rows the Working section shows before «More», 1–200. / Сколько строк показывать в «Работают» до «Ещё», 1–200.",
      experimental_schema: limitSchema("workingVisible"),
      default: LIMIT_DEFAULTS.workingVisible,
    },
    sectionVisible: {
      type: "number",
      label: "Rows in other sections / Строк в остальных разделах",
      description: "Rows Drafts and Servers each show before «More», 1–200. / Сколько строк показывать в «Черновиках» и «Серверах» (в каждом) до «Ещё», 1–200.",
      experimental_schema: limitSchema("sectionVisible"),
      default: LIMIT_DEFAULTS.sectionVisible,
    },
    recentVisible: {
      type: "number",
      label: "Rows in Recent / Строк в «Недавних»",
      description: "Finished and waiting threads the Recent section shows before «More», 1–200. / Сколько завершённых и ждущих тебя тредов «Недавних» показывать до «Ещё», 1–200.",
      experimental_schema: limitSchema("recentVisible"),
      default: LIMIT_DEFAULTS.recentVisible,
    },
    childThreadsUnread: {
      type: "boolean",
      label: `${DICTS.en.settingsChildUnread} / ${DICTS.ru.settingsChildUnread}`,
      description: `${DICTS.en.settingsChildUnreadHint} / ${DICTS.ru.settingsChildUnreadHint}`,
      default: true,
    },
    ...Object.fromEntries(
      SECTION_IDS.map((id) => {
        const key = SECTION_TITLE_KEYS[id];
        return [
          collapsedKey(id),
          {
            type: "boolean" as const,
            label: `${DICTS.en[key]} collapsed by default / ${DICTS.ru[key]}: свёрнут по умолчанию`,
            description: `The ${DICTS.en[key]} section starts collapsed. / Раздел «${DICTS.ru[key]}» по умолчанию свёрнут.`,
            default: SECTION_COLLAPSED_DEFAULTS[id],
          },
        ];
      }),
    ),
    moreStep: {
      type: "number",
      label: "«More» step / Шаг «Ещё»",
      description: "Rows each «More» click reveals, 1–200. / Сколько строк открывает каждый клик по «Ещё», 1–200.",
      experimental_schema: limitSchema("moreStep"),
      default: LIMIT_DEFAULTS.moreStep,
    },
  });

  bb.rpc.register(rpcContract, {
    prefs_get: read,
    peer_get: () => peer.get(),
    peer_refresh: async () => {
      await peer.refresh();
      return null;
    },
    peer_prefs_patch: async (ops) => {
      await peer.patch(ops);
      return null;
    },
    peer_act: async ({ action, threadId }) => {
      await peer.act(action, threadId);
      return null;
    },
    peer_open: async (target) => {
      await peer.open(target);
      return null;
    },
    pending_take: () => peer.takePending(),
    background_get: () => background.counts(),
    server_stop: ({ threadId }) => background.stop(threadId),
    prefs_patch: (ops) => patchWith(() => ops),
    settings_set: async (patch) => {
      // `experimental_set` validates against each setting's schema and rejects a bad value with its message.
      await settings.experimental_set(patch);
      return null;
    },
  });

  // No `thread.archived` handler: archiving keeps the marks so that the undo brings the thread back where it was.
  // Archived threads ignore marks in the sidebar; the daily cleanup drops the marks of threads that stay archived.
  bb.events.on("thread.deleted", async ({ thread }) => {
    await dropMarks(thread.id, ["postponed", "closed"]);
  });
  // A thread the user resumed must not fall back into «Позже» when its turn ends.
  bb.events.on("thread.active", async ({ thread }) => {
    await dropMarks(thread.id, ["postponed"]);
  });

  // bb marks only threads without a parent unread when they finish; an error raises a child by itself.
  bb.events.on("thread.idle", async ({ thread }) => {
    if (thread.parentThreadId === null || thread.archivedAt !== null || thread.visibility === "hidden") return;
    if (!(await settings.get()).childThreadsUnread) return;
    // A stopped thread goes idle too. The last event tells, also when the plugin was reloaded during the turn.
    const [last] = await bb.sdk.threads.events.list({ threadId: thread.id, types: ["turn/completed", "system/thread/interrupted"], order: "desc", limit: "1" });
    if (last?.type !== "turn/completed" || last.data.status !== "completed") return;
    // `markUnread` does not move `latestAttentionAt`, so an old «Закрыть» mark would still hide the thread.
    await dropMarks(thread.id, ["closed"]);
    await bb.sdk.threads.markUnread({ threadId: thread.id });
  });

  async function cleanup(): Promise<void> {
    const stored = await read();
    const ids = [...new Set([...Object.keys(stored.postponed), ...Object.keys(stored.closed)])];
    const found = new Map<string, ThreadMarkInfo>();
    for (let from = 0; from < ids.length; from += LIST_BATCH) {
      const batch = ids.slice(from, from + LIST_BATCH);
      // `threads.list` keeps its other filters with `threadIds`: live and archived threads come from separate queries.
      for (const archived of [false, true]) {
        for (const row of await bb.sdk.threads.list({ threadIds: batch, limit: LIST_BATCH, archived, includeHidden: true })) {
          found.set(row.id, { archivedAt: row.archivedAt, latestAttentionAt: row.latestAttentionAt });
        }
      }
    }
    // Marks added while the list was loading are not in `ids` and stay.
    await patchWith((prefs) => cleanupOps(prefs, ids, found, Date.now()));
  }
  bb.background.schedule("cleanup-marks", CLEANUP_CRON, cleanup);

  bb.cli.register({
    name: "inbox-sidebar",
    summary: DICTS.en.cliSummary,
    commands: [
      { name: "export", summary: DICTS.en.cliExportSummary, usage: "bb inbox-sidebar export [<file>]" },
      { name: "import", summary: DICTS.en.cliImportSummary, usage: "bb inbox-sidebar import <file>" },
      { name: "reset", summary: DICTS.en.cliResetSummary, usage: "bb inbox-sidebar reset" },
      { name: "peer", summary: "Show, set or remove the second laptop whose threads join this sidebar", usage: "bb inbox-sidebar peer [set <url> [<its machine id here>] | off]" },
      { name: "patch", summary: "Apply mark changes sent by the second laptop", usage: "bb inbox-sidebar patch <json>" },
      { name: "open-next", summary: "Choose what the next window that loads this server opens", usage: "bb inbox-sidebar open-next <json>" },
    ],
    run: async (argv, ctx) => {
      // The server has no browser: `auto` gives English here.
      const t = DICTS[resolveLanguage((await settings.get()).language, undefined)];
      const file = (arg: string) => resolve(ctx.cwd ?? process.cwd(), arg);
      if (argv[0] === "export" && argv.length <= 2) {
        const json = JSON.stringify(await read(), null, 2) + "\n";
        if (argv[1] === undefined) return { exitCode: 0, stdout: json };
        await writeFile(file(argv[1]), json);
        return { exitCode: 0, stdout: t.cliSaved(file(argv[1])) };
      }
      if (argv[0] === "import" && argv.length === 2) {
        let raw: unknown;
        try {
          raw = JSON.parse(await readFile(file(argv[1]), "utf8"));
        } catch (cause) {
          return { exitCode: 1, stdout: t.cliReadFailed(file(argv[1]), cause instanceof Error ? cause.message : String(cause)) };
        }
        const known = Object.keys(DEFAULT_PREFS);
        if (typeof raw !== "object" || raw === null || Array.isArray(raw) || !Object.keys(raw).some((key) => known.includes(key))) {
          return { exitCode: 1, stdout: t.cliNotPrefsFields(known.join(", ")) };
        }
        const parsed = prefsSchema.safeParse({ ...DEFAULT_PREFS, ...raw });
        if (!parsed.success) return { exitCode: 1, stdout: t.cliNotPrefsInvalid(parsed.error.message) };
        await serial(() => write(parsed.data));
        return { exitCode: 0, stdout: t.cliLoaded(file(argv[1])) };
      }
      if (argv[0] === "peer") {
        if (argv[1] === "set" && argv[2] !== undefined && argv.length <= 4) {
          const url = URL.parse(argv[2]);
          if (url === null || url.protocol !== "https:") return { exitCode: 2, stdout: "The address must start with https://\n" };
          await peer.configure({ url: url.origin, aliasId: argv[3] ?? null });
        } else if (argv[1] === "off" && argv.length === 2) await peer.configure(null);
        else if (argv.length !== 1) return { exitCode: 2, stdout: t.cliUsage };
        return { exitCode: 0, stdout: JSON.stringify(await peer.status(), null, 2) + "\n" };
      }
      if ((argv[0] === "patch" || argv[0] === "open-next") && argv.length === 2) {
        let raw: unknown;
        try {
          raw = JSON.parse(argv[1]);
        } catch {
          return { exitCode: 2, stdout: "Not JSON\n" };
        }
        if (argv[0] === "patch") {
          const ops = prefsOpSchema.array().safeParse(raw);
          if (!ops.success) return { exitCode: 2, stdout: ops.error.message + "\n" };
          await patchWith(() => ops.data as PrefsOp[]);
        } else {
          const target = openTargetSchema.safeParse(raw);
          if (!target.success) return { exitCode: 2, stdout: target.error.message + "\n" };
          peer.setPending(target.data);
        }
        return { exitCode: 0, stdout: "ok\n" };
      }
      if (argv[0] === "reset" && argv.length === 1) {
        await serial(() => write(DEFAULT_PREFS));
        return { exitCode: 0, stdout: t.cliResetDone };
      }
      return { exitCode: argv.length === 0 || argv[0] === "help" ? 0 : 2, stdout: t.cliUsage };
    },
  });
}

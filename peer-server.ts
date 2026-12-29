// Reads the second laptop's own bb server through the bb CLI this machine is already enrolled with, and passes marks and actions back.
// Threads stay on the server that runs them: nothing here makes one laptop depend on the other.
import { execFile } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { parsePrefs } from "./lib/contract.ts";
import { DEFAULT_PREFS } from "./lib/model.ts";
import type { PrefsOp } from "./lib/model.ts";
import { PEER_PERSONAL, opsToPeer, parsePeerThread, patchPeer, prefsFromPeer, toPeerProject } from "./lib/peer.ts";
import type { PeerSnapshot, PeerThread } from "./lib/peer.ts";

export interface PeerConfig {
  url: string;
  /** The peer's id in this server's machine list. */
  aliasId: string | null;
}
export interface OpenTarget {
  threadId?: string;
  projectId?: string;
  /** Tab to keep selected. */
  scope?: string;
}
export type PeerAction = "archive" | "unarchive" | "read" | "unread";
export type RunPeer = (config: PeerConfig, args: readonly string[]) => Promise<string>;

const CONFIG_KEY = "peer";
const CACHE_KEY = "peerCache";
const TIMEOUT_MS = 30_000;
/** Threads are re-read when older than this; projects, machines and marks less often. */
const THREADS_TTL_MS = 15_000;
const REST_TTL_MS = 120_000;
/** A busy laptop misses an answer now and then; two in a row mean it is offline. */
const OFFLINE_AFTER = 2;
const CACHE_EVERY_MS = 300_000;
/** bb keeps at most 256 KB per value. */
const CACHE_THREADS = 300;
const CACHE_MAX = 240_000;
const PENDING_TTL_MS = 45_000;
const START_WAIT_MS = 25_000;
const START_RETRY_MS = 1_500;

const dataDir = (config: PeerConfig) => join(homedir(), ".bb-machines", new URL(config.url).host);

export const runPeerCli: RunPeer = (config, args) =>
  new Promise((resolve, reject) => {
    const dir = dataDir(config);
    const cli = join(dir, "npm", "bin", "bb");
    if (!existsSync(cli)) return reject(new Error(`no bb CLI for ${config.url} in ${dir}`));
    const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("BB_")));
    // The server runs on bb Desktop's own runtime, so the CLI needs no separate Node.js.
    Object.assign(env, { ELECTRON_RUN_AS_NODE: "1", BB_DATA_DIR: dir, BB_SERVER_URL: config.url });
    execFile(process.execPath, [realpathSync(cli), ...args], { env, timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error === null) resolve(stdout);
      else reject(new Error((stderr.trim() || stdout.trim() || error.message).slice(0, 300)));
    });
  });

export function trackPeer(bb: BbPluginApi, run: RunPeer = runPeerCli, clock: () => number = Date.now) {
  let config: PeerConfig | null = null;
  let snapshot: PeerSnapshot | null = null;
  let threadsAt = 0;
  let restAt = 0;
  let cachedAt = 0;
  let failures = 0;
  let lastError: string | null = null;
  let running: Promise<void> | null = null;
  /** Changes queued or being sent, and changes whose CLI call has ended, failed ones included: one may time out here and still apply there. */
  let patching = 0;
  let patched = 0;
  let patches: Promise<void> = Promise.resolve();
  let pending: { at: number; target: OpenTarget } | null = null;

  const publish = (next: PeerSnapshot | null) => {
    // `lastOkAt` moves on every read; alone it is no news while the peer is online.
    const key = (value: PeerSnapshot | null) => JSON.stringify(value === null ? null : { ...value, lastOkAt: value.online ? 0 : value.lastOkAt });
    const changed = key(snapshot) !== key(next);
    snapshot = next;
    if (changed) bb.rpc.experimental_invalidate(["peer"]);
  };

  const loaded = (async () => {
    config = (await bb.storage.kv.get<PeerConfig>(CONFIG_KEY)) ?? null;
    if (config === null) return;
    const cache = await bb.storage.kv.get<PeerSnapshot>(CACHE_KEY);
    if (cache !== undefined && cache.url === config.url) {
      // A restart here says nothing about the peer: keep its last state, and let the first failed read decide.
      // A copy saved by an older version lacks the fields added since.
      snapshot = { ...cache, prefs: parsePrefs(cache.prefs, (message) => bb.log.warn(message)) };
      failures = OFFLINE_AFTER - 1;
    }
  })();
  loaded.catch((cause: unknown) => bb.log.warn(`inbox-sidebar peer: ${String(cause)}`));

  async function saveCache(): Promise<void> {
    if (snapshot === null || clock() - cachedAt < CACHE_EVERY_MS) return;
    cachedAt = clock();
    const recent = [...snapshot.threads].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, CACHE_THREADS);
    const value = { ...snapshot, threads: recent };
    if (Buffer.byteLength(JSON.stringify(value)) < CACHE_MAX) await bb.storage.kv.set(CACHE_KEY, value);
  }

  async function read(current: PeerConfig): Promise<void> {
    const json = async (args: string[]) => JSON.parse(await run(current, args)) as unknown;
    const rows = (value: unknown, key: string) => (Array.isArray(value) ? value : ((value as Record<string, unknown>)[key] ?? [])) as Record<string, unknown>[];
    try {
      const startedAt = clock();
      const patchedBefore = patched;
      const threads = rows(await json(["thread", "list", "--limit", "2000", "--json"]), "threads")
        .map(parsePeerThread)
        .filter((thread): thread is PeerThread => thread !== null);
      let next: PeerSnapshot | null = snapshot;
      if (next === null || startedAt - restAt >= REST_TTL_MS) {
        const machines = rows(await json(["machine", "list", "--json"]), "machines");
        const selfId = await readFile(join(dataDir(current), "host-id"), "utf8").then((text) => text.trim(), () => null);
        // The server's own machine reaches it directly; every other one has a route.
        const own = machines.find((machine) => machine.id !== selfId && machine.route === null) ?? machines.find((machine) => machine.id !== selfId);
        if (own === undefined) throw new Error("the peer lists no machine of its own");
        const projects = rows(await json(["project", "list", "--json"]), "projects").map((project) => ({ id: String(project.id), name: String(project.name) }));
        const prefs = prefsFromPeer(parsePrefs(JSON.parse(await run(current, ["inbox-sidebar", "export"])), () => undefined));
        next = {
          url: current.url, aliasId: current.aliasId, selfId, hostId: String(own.id), name: String(own.name),
          online: true, lastOkAt: startedAt, threads, prefs,
          projects: [...projects.filter((project) => project.id !== "proj_personal"), { id: PEER_PERSONAL, name: "Personal" }],
        };
        // Marks read alongside a change may lack it: keep the ones on screen and leave `restAt`, so the next refresh reads them again.
        if (patching === 0 && patched === patchedBefore) restAt = startedAt;
        else if (snapshot !== null) next.prefs = snapshot.prefs;
      }
      if (config !== current) return;
      failures = 0;
      lastError = null;
      publish({ ...next, threads, online: true, lastOkAt: clock() });
      await saveCache();
    } catch (cause) {
      if (config !== current) return;
      failures += 1;
      lastError = cause instanceof Error ? cause.message : String(cause);
      if (failures >= OFFLINE_AFTER && snapshot !== null) publish({ ...snapshot, online: false });
    } finally {
      threadsAt = clock();
    }
  }

  /** One read at a time; `force` starts another after the current one, so it sees what was just changed. */
  async function refresh(force = false): Promise<void> {
    await loaded;
    const current = config;
    if (current === null) return;
    if (running !== null) {
      if (!force) return running;
      await running;
    }
    if (!force && clock() - threadsAt < THREADS_TTL_MS) return;
    running ??= read(current).finally(() => {
      running = null;
    });
    return running;
  }

  async function need(): Promise<PeerConfig> {
    await loaded;
    if (config === null) throw new Error("no second laptop is set up");
    return config;
  }

  return {
    async get(): Promise<PeerSnapshot | null> {
      await loaded;
      return config === null ? null : snapshot;
    },
    refresh,
    async patch(ops: readonly PrefsOp[]): Promise<void> {
      const current = await need();
      const send = async () => {
        await run(current, ["inbox-sidebar", "patch", JSON.stringify(opsToPeer(ops))]);
        if (snapshot !== null) publish(patchPeer(snapshot, ops));
        restAt = 0;
      };
      patching += 1;
      // One at a time, or a later change could reach the peer first. The next one starts after a failure too; only its own caller sees it.
      patches = patches.then(send, send).finally(() => {
        patching -= 1;
        patched += 1;
      });
      await patches;
    },
    async act(action: PeerAction, threadId: string): Promise<void> {
      await run(await need(), ["thread", action, threadId]);
      if (snapshot !== null) {
        const threads = action === "archive"
          ? snapshot.threads.filter((thread) => thread.id !== threadId)
          : snapshot.threads.map((thread) => (thread.id === threadId && action !== "unarchive" ? { ...thread, isUnread: action === "unread" } : thread));
        publish({ ...snapshot, threads });
      }
      void refresh(true);
    },
    /** Tells the peer what to show when this window switches to it. */
    async open(target: OpenTarget): Promise<string> {
      const current = await need();
      const sent = target.projectId === undefined ? target : { ...target, projectId: toPeerProject(target.projectId) };
      // A laptop whose server only starts with this switch answers a little later.
      const until = clock() + (snapshot?.online === false ? START_WAIT_MS : 0);
      for (;;) {
        try {
          await run(current, ["inbox-sidebar", "open-next", JSON.stringify(sent)]);
          break;
        } catch (cause) {
          if (clock() >= until) throw cause;
          await new Promise((resolve) => setTimeout(resolve, START_RETRY_MS));
        }
      }
      return current.url;
    },
    setPending(target: OpenTarget): void {
      pending = { at: clock(), target };
    },
    takePending(): OpenTarget | null {
      const taken = pending;
      pending = null;
      return taken !== null && clock() - taken.at < PENDING_TTL_MS ? taken.target : null;
    },
    async configure(next: PeerConfig | null): Promise<void> {
      await loaded;
      config = next;
      restAt = threadsAt = cachedAt = failures = 0;
      await bb.storage.kv.delete(CACHE_KEY);
      if (next === null) await bb.storage.kv.delete(CONFIG_KEY);
      else await bb.storage.kv.set(CONFIG_KEY, next);
      publish(null);
      if (next !== null) await refresh(true);
    },
    async status() {
      await loaded;
      return {
        url: config?.url ?? null, aliasId: config?.aliasId ?? null, name: snapshot?.name ?? null, online: snapshot?.online ?? false,
        threads: snapshot?.threads.length ?? 0, projects: snapshot?.projects.length ?? 0,
        marks: Object.keys(snapshot?.prefs.closed ?? DEFAULT_PREFS.closed).length, lastError,
      };
    },
  };
}

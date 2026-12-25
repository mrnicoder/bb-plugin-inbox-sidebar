import { useCallback, useEffect, useMemo, useRef } from "react";
import { toast } from "sonner";
import { experimental_useRpcMutation, experimental_useRpcQuery, experimental_useServers, useBbNavigate, useSdk } from "@get-bb/plugin-sdk/app";
import { rpcContract } from "../lib/contract.ts";
import { peerIds, peerServer } from "../lib/peer.ts";
import type { PeerSnapshot } from "../lib/peer.ts";
import { setHostScope } from "../lib/view-store.ts";
import type { ThreadsApi } from "./thread-ops.ts";
import { useT } from "./useT.ts";

const POLL_MS = 20_000;
const PENDING_WINDOW_MS = 30_000;
const PENDING_EVERY_MS = 1_500;
/** A switch does not wait longer than this for the other laptop to confirm. */
const SWITCH_WAIT_MS = 1_500;
/** Once per page load, however often the component mounts. */
let pendingDone = false;
const NO_IDS: ReadonlySet<string> = new Set();

/** `loading`: nothing has loaded yet and no error came; a retry of a failed first load sets it again. */
export function usePeer(): { peer: PeerSnapshot | null; owned: ReadonlySet<string>; loading: boolean } {
  const query = experimental_useRpcQuery({ contract: rpcContract, method: "peer_get", input: null });
  const peer = query.data ?? null;
  const owned = useMemo(() => (peer === null ? NO_IDS : peerIds(peer)), [peer]);
  return { peer, owned, loading: query.isLoading };
}

/** Keeps the second laptop's list fresh while the window is visible; news arrives through the `peer` tag. */
export function usePeerPolling(): void {
  const { mutate } = experimental_useRpcMutation({ contract: rpcContract, method: "peer_refresh" });
  useEffect(() => {
    const tick = () => {
      // ub-allow: an unreachable laptop shows as a red dot; a failed poll itself needs no message.
      if (document.visibilityState === "visible") mutate(null).catch(() => undefined);
    };
    tick();
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [mutate]);
}

/**
 * After a switch from the other laptop: opens what was clicked there. A busy laptop may deliver it after this page loaded,
 * so the page asks for a while, until it arrives or the user does something here.
 */
export function usePendingOpen(): void {
  const { mutate } = experimental_useRpcMutation({ contract: rpcContract, method: "pending_take" });
  const navigate = useBbNavigate();
  const go = useRef(navigate);
  go.current = navigate;
  useEffect(() => {
    const until = performance.now() + PENDING_WINDOW_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = pendingDone;
    const stop = () => {
      stopped = pendingDone = true;
      clearTimeout(timer);
      window.removeEventListener("pointerdown", stop, true);
      window.removeEventListener("keydown", stop, true);
    };
    const ask = async () => {
      // ub-allow: a missed answer is asked for again; the page works without it.
      const target = await mutate(null).catch(() => null);
      if (stopped) return;
      if (target !== null) {
        stop();
        if (target.scope !== undefined) setHostScope(target.scope);
        if (target.threadId !== undefined) go.current.toThread(target.threadId);
        else go.current.toCompose({ ...(target.projectId === undefined ? {} : { projectId: target.projectId }), focusPrompt: true });
      } else if (performance.now() < until) timer = setTimeout(() => void ask(), PENDING_EVERY_MS);
      else stop();
    };
    if (!stopped) {
      window.addEventListener("pointerdown", stop, true);
      window.addEventListener("keydown", stop, true);
      void ask();
    }
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("pointerdown", stop, true);
      window.removeEventListener("keydown", stop, true);
    };
  }, [mutate]);
}

/**
 * Opens a thread or the new-thread screen on the second laptop's own server, so the work there never depends on this one.
 * Answers false when it cannot switch; `quiet` leaves out the message about it.
 */
export function useOpenOnPeer(peer: PeerSnapshot | null): (target: { threadId?: string; projectId?: string }, quiet?: boolean) => boolean {
  const { mutate } = experimental_useRpcMutation({ contract: rpcContract, method: "peer_open" });
  const servers = experimental_useServers();
  const navigate = useBbNavigate();
  const t = useT();
  const latest = useRef({ peer, servers });
  latest.current = { peer, servers };
  return useCallback(
    (target, quiet = false) => {
      const { peer: to, servers: list } = latest.current;
      if (to === null) return false;
      const server = list === null ? undefined : peerServer(list.servers, to.url);
      // This window runs on that very laptop: bb starts its server on the switch, so a red dot is no obstacle.
      const ownLaptop = server?.kind === "local";
      if (!to.online && !ownLaptop) {
        if (!quiet) toast.error(t.peerOffline(to.name));
        return false;
      }
      if (server === undefined && (list !== null || quiet)) {
        if (!quiet) toast.error(t.peerNotListed(to.url));
        return false;
      }
      const toastId = toast.loading(t.peerOpening(to.name));
      // The server passes the target on even after this page is gone.
      const sent = mutate({ ...target, scope: to.hostId });
      const wait = new Promise<void>((resolve) => setTimeout(resolve, SWITCH_WAIT_MS));
      Promise.race([sent.then(() => undefined), wait]).then(
        () => {
          toast.dismiss(toastId);
          if (server !== undefined) list?.switchTo(server.id);
          else navigate.openUrl(to.url);
        },
        (cause: unknown) => {
          if (!ownLaptop) return toast.error(cause instanceof Error ? cause.message : String(cause), { id: toastId });
          toast.dismiss(toastId);
          list?.switchTo(server.id);
        },
      );
      return true;
    },
    [mutate, navigate, t],
  );
}

/** bb's thread calls, sent to the laptop that owns the thread. */
export function useThreadsApi(): { threads: ThreadsApi } {
  const sdk = useSdk();
  const { owned } = usePeer();
  const { mutate } = experimental_useRpcMutation({ contract: rpcContract, method: "peer_act" });
  const ids = useRef(owned);
  ids.current = owned;
  return useMemo(() => {
    const route = (action: "archive" | "unarchive" | "read" | "unread", own: (args: { threadId: string }) => Promise<unknown>) =>
      (args: { threadId: string }) => (ids.current.has(args.threadId) ? mutate({ action, threadId: args.threadId }) : own(args));
    // An archived thread leaves the snapshot, so its undo remembers where it lives.
    const archivedThere = new Set<string>();
    return {
      threads: {
        markRead: route("read", (args) => sdk.threads.markRead(args)),
        markUnread: route("unread", (args) => sdk.threads.markUnread(args)),
        archive: (args) => {
          if (!ids.current.has(args.threadId)) return sdk.threads.archive(args);
          archivedThere.add(args.threadId);
          return mutate({ action: "archive", threadId: args.threadId });
        },
        unarchive: (args) =>
          archivedThere.has(args.threadId) || ids.current.has(args.threadId)
            ? mutate({ action: "unarchive", threadId: args.threadId })
            : sdk.threads.unarchive(args),
      },
    };
  }, [sdk, mutate]);
}

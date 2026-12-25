import { useCallback, useMemo, useRef } from "react";
import { experimental_useRpcMutation, experimental_useRpcQuery } from "@get-bb/plugin-sdk/app";
import { rpcContract } from "../lib/contract.ts";
import { DEFAULT_PREFS, applyOps, diffPrefs } from "../lib/model.ts";
import type { SidebarPrefs } from "../lib/model.ts";
import { mergePrefs, patchPeer, splitOps } from "../lib/peer.ts";
import { usePeer } from "./usePeer.ts";

export interface PrefsState {
  /** Null until the first load. If the load failed: the defaults, read-only (`update` does nothing). */
  prefs: SidebarPrefs | null;
  error: string | null;
  update: (change: (prefs: SidebarPrefs) => SidebarPrefs) => void;
}

// ub-allow: a rejected write is reported through mutation.error (returned as `error`); the optimistic value rolls back.
const showInError = (work: Promise<unknown>): void => void work.catch(() => undefined);

/**
 * Synced preferences through the SDK's shared RPC cache: one copy for all components, retries, server-driven refresh.
 * `report` receives every write, for a caller that does not show `error`; `error` belongs to this hook instance only.
 */
export function usePrefs(report: (work: Promise<unknown>) => void = showInError): PrefsState {
  const query = experimental_useRpcQuery({ contract: rpcContract, method: "prefs_get", input: null });
  const mutation = experimental_useRpcMutation({
    contract: rpcContract,
    method: "prefs_patch",
    optimistic: (ops, cache) => cache.update("prefs_get", null, (current) => applyOps(current, ops)),
  });
  const peerMutation = experimental_useRpcMutation({
    contract: rpcContract,
    method: "peer_prefs_patch",
    optimistic: (ops, cache) => cache.update("peer_get", null, (current) => (current === null ? null : patchPeer(current, ops))),
  });
  const { peer, owned } = usePeer();
  const own = query.data ?? null;
  // The second laptop keeps its own marks; the sidebar shows both as one.
  const loaded = useMemo(() => (own === null || peer === null ? own : mergePrefs(own, peer.prefs)), [own, peer]);
  const parts = useRef({ own, peer, owned });
  parts.current = { own, peer, owned };
  // Latest value including writes made since the last render, so two quick updates both apply.
  const latest = useRef<SidebarPrefs | null>(loaded);
  latest.current = loaded;
  const reportRef = useRef(report);
  reportRef.current = report;
  const update = useCallback(
    (change: (prefs: SidebarPrefs) => SidebarPrefs) => {
      if (latest.current === null) return;
      const next = change(latest.current);
      // Only what changed goes to the server, so another device's edits to other keys survive.
      const ops = diffPrefs(latest.current, next);
      if (ops.length === 0) return;
      latest.current = next;
      const { own: mine, peer: theirs, owned: ids } = parts.current;
      if (mine === null || theirs === null) {
        reportRef.current(mutation.mutate(ops));
        return;
      }
      const split = splitOps(ops, ids, mine, theirs.prefs);
      if (split.local.length > 0) reportRef.current(mutation.mutate(split.local));
      if (split.peer.length > 0) reportRef.current(peerMutation.mutate(split.peer));
    },
    [mutation.mutate, peerMutation.mutate],
  );
  const error = (query.error ?? mutation.error ?? peerMutation.error)?.message ?? null;
  return { prefs: loaded ?? (query.error === null ? null : DEFAULT_PREFS), error, update };
}

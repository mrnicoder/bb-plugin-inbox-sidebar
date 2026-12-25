import { useEffect, useState } from "react";
import { useSdk } from "@get-bb/plugin-sdk/app";
import type { Host } from "../lib/hosts.ts";

interface HostsData {
  hosts: readonly Host[];
  primaryHostId: string | null;
}

/** The last answer outlives the component: a list opened again starts with it and does not wait for the machines. */
let last: HostsData | null = null;

export function useHosts(): { data: HostsData | null; error: string | null } {
  const sdk = useSdk();
  const [data, setData] = useState(last);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let pending: AbortController | undefined;
    const refresh = async () => {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      const { signal } = controller;
      try {
        const [hosts, { primaryHostId }] = await Promise.all([
          sdk.hosts.list({ signal }),
          sdk.system.config({ signal }),
        ]);
        if (signal.aborted) return;
        last = { hosts, primaryHostId };
        setData(last);
        setError(null);
      } catch (cause: unknown) {
        if (signal.aborted) return;
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    };
    const unsubscribe = sdk.subscribe({ event: "host:changed", callback: refresh });
    void refresh();
    return () => {
      unsubscribe();
      pending?.abort();
    };
  }, [sdk]);

  return { data, error };
}

import { useMemo } from "react";
import { experimental_useRpcQuery } from "@get-bb/plugin-sdk/app";
import { rpcContract } from "../lib/contract.ts";
import { withBackground } from "../lib/background.ts";
import type { BackgroundCounts } from "../lib/background.ts";

const NONE: Readonly<BackgroundCounts> = {};

/** The threads with their unreported background tasks and shell-task servers; as bb gives them until those load. */
export function useBackground<T extends { id: string; activity: { backgroundCommands: number } }>(threads: readonly T[]): (T & { servers?: number })[] {
  const counts = experimental_useRpcQuery({ contract: rpcContract, method: "background_get", input: null }).data ?? NONE;
  return useMemo(() => withBackground(threads, counts), [threads, counts]);
}

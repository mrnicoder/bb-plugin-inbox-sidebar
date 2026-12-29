// A stand-in for the bb app: gives the built plugin bundle (dist/app.js) the shared runtime it expects and
// mounts its slots over invented data. Used by scripts/quality-serve.ts only; never part of the plugin.
// Like bb, it keeps the object of an unchanged thread between updates.
import * as React from "react";
import * as ReactDOM from "react-dom";
import * as ReactDOMClient from "react-dom/client";
import * as jsxRuntime from "react/jsx-runtime";
import * as clsx from "clsx";
import * as tailwindMerge from "tailwind-merge";
import * as sonner from "sonner";
import * as zod from "zod";
import * as radixDialog from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as ContextMenu from "@radix-ui/react-context-menu";
import type {
  ExperimentalThreadHeaderTitleProps, PluginThreadActionTarget, PluginThreadListProps, PluginThreadActionsContextMenuProps, PluginThreadActionsMenuProps,
} from "@get-bb/plugin-sdk/app";
import { background, drafts, hosts, makeThreads, prefs, projects } from "./data.ts";
import type { StandThread } from "./data.ts";

const query = new URLSearchParams(location.search);
const view = query.get("view") ?? "sidebar";
const PLUGIN = "inbox-sidebar";

function store<T>(value: T) {
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T) { value = next; for (const listener of listeners) listener(); },
    subscribe(listener: () => void) { listeners.add(listener); return () => void listeners.delete(listener); },
  };
}
const useStore = <T,>(s: ReturnType<typeof store<T>>): T => React.useSyncExternalStore(s.subscribe, s.get);

const threads = store<readonly StandThread[]>(makeThreads(Number(query.get("n") ?? 300)));
type Value = string | number | boolean;
type Values = Record<string, Value | null>;
const settings = store<Record<string, Value>>({ language: query.get("lang") ?? "ru" });
const rpc: Record<string, ReturnType<typeof store<unknown>>> = { prefs_get: store<unknown>(prefs), background_get: store<unknown>(background), peer_get: store<unknown>(null) };

const patch = (id: string, change: Partial<StandThread>) => threads.set(threads.get().map((t) => (t.id === id ? { ...t, ...change } : t)));
const later = <T,>(value: T) => new Promise<T>((resolve) => setTimeout(resolve, 30, value));
const act = (change: (id: string) => Partial<StandThread>) => async ({ threadId }: { threadId: string }) => { patch(threadId, change(threadId)); };
const sdk = {
  threads: {
    markRead: act(() => ({ isUnread: false, indicator: "none" })),
    markUnread: act(() => ({ isUnread: true, indicator: "unread-success" })),
    archive: act(() => ({ isArchived: true, archivedAt: Date.now() })),
    unarchive: act(() => ({ isArchived: false, archivedAt: null })),
    update: async ({ threadId, title }: { threadId: string; title: string }) => patch(threadId, { title, displayTitle: title }),
  },
  hosts: { list: () => later(hosts) },
  system: { config: () => later({ primaryHostId: "host_mac" }) },
  subscribe: () => () => undefined,
};
const navigate = { toCompose() {}, toThread() {} };
type Cache = typeof cache;
const cache = { update: (method: string, _input: unknown, change: (current: unknown) => unknown) => rpc[method]?.set(change(rpc[method].get())) };

type Action = { id: string; useData: () => unknown; item: (args: { thread: PluginThreadActionTarget; data: unknown }) => { label: string; run: () => void } | null };
interface Slot<Props> { id: string; component: React.ComponentType<Props> }
interface Footer { id: string; label: string; onActivate: () => void }
interface Slots { list: Slot<PluginThreadListProps>[]; header: Slot<ExperimentalThreadHeaderTitleProps>[]; overlay: Slot<object>[]; nav: Slot<object>[]; actions: Action[]; footer: Footer[] }
const slots: Slots = { list: [], header: [], overlay: [], nav: [], actions: [], footer: [] };

const ActionData = React.createContext<Record<string, unknown>>({});
function ActionDataProvider({ children }: { children: React.ReactNode }) {
  const data = Object.fromEntries(slots.actions.map((a) => [a.id, a.useData()]));
  return <ActionData.Provider value={data}>{children}</ActionData.Provider>;
}
const itemClass = "stand-item";
function MenuItems({ thread, Item }: { thread: PluginThreadActionTarget; Item: typeof DropdownMenu.Item | typeof ContextMenu.Item }) {
  const data = React.useContext(ActionData);
  const items = slots.actions.map((a) => ({ id: a.id, item: a.item({ thread, data: data[a.id] }) }));
  return <>
    <Item className={itemClass}>Rename</Item>
    {items.map(({ id, item }) => (item === null ? null : <Item key={id} className={itemClass} onSelect={item.run}>{item.label}</Item>))}
  </>;
}

/** Every thread row renders one context menu, so this counts row renders. */
let rowRenders = 0;
const pluginSdkApp = {
  definePluginApp: (setup: unknown) => setup,
  experimental_Icon: ({ name, ...props }: { name: string }) => <svg viewBox="0 0 24 24" data-icon={name} aria-hidden="true" {...props} />,
  experimental_ProviderIcon: ({ className, "aria-label": label }: { className?: string; "aria-label"?: string }) => <svg viewBox="0 0 24 24" role="img" className={className} aria-label={label}><circle cx="12" cy="12" r="9" fill="currentColor" /></svg>,
  experimental_ThreadActionsMenu: ({ thread, trigger, side, align }: PluginThreadActionsMenuProps) => (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{trigger({})}</DropdownMenu.Trigger>
      <DropdownMenu.Portal><DropdownMenu.Content className="stand-menu" side={side} align={align}><MenuItems thread={thread} Item={DropdownMenu.Item} /></DropdownMenu.Content></DropdownMenu.Portal>
    </DropdownMenu.Root>
  ),
  experimental_ThreadActionsContextMenu: ({ thread, children }: PluginThreadActionsContextMenuProps) => {
    rowRenders += 1;
    return <ContextMenu.Root>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal><ContextMenu.Content className="stand-menu"><MenuItems thread={thread} Item={ContextMenu.Item} /></ContextMenu.Content></ContextMenu.Portal>
    </ContextMenu.Root>;
  },
  experimental_useProviders: () => ({ providers: [{ id: "agent-a", displayName: "Agent A" }, { id: "agent-b", displayName: "Agent B" }] }),
  experimental_useRpcQuery: ({ method }: { method: string }) => ({ data: useStore(rpc[method]!), error: null, isLoading: false, isFetching: false, refetch: async () => undefined }),
  experimental_useRpcMutation: ({ method, optimistic }: { method: string; optimistic?: (input: Values, cache: Cache) => void }) => {
    const predict = React.useRef(optimistic);
    predict.current = optimistic;
    const mutate = React.useCallback(async (input: Values) => {
      predict.current?.(input, cache);
      if (method === "settings_set") settings.set(Object.fromEntries(Object.entries({ ...settings.get(), ...input }).filter((entry): entry is [string, Value] => entry[1] !== null)));
      return later(method === "server_stop" ? { stopped: 1, exited: true } : null);
    }, [method]);
    return { mutate, isPending: false, pendingInputs: [], error: null, reset() {} };
  },
  experimental_useServers: () => null,
  experimental_useSidebarThreads: (options?: { experimental_lifecycles?: readonly string[] }) => {
    const all = useStore(threads);
    const withArchived = options?.experimental_lifecycles?.includes("archived") === true;
    return React.useMemo(() => ({
      experimental_archived: withArchived ? { status: "ready", hasNextPage: false, isFetchingNextPage: false, isFetchNextPageError: false, fetchNextPage: async () => undefined } : null,
      // Like bb: unchanged threads keep their objects, projects are mapped anew on every change.
      status: "ready", threads: withArchived ? all : all.filter((t) => !t.isArchived), projects: projects.map((p) => ({ ...p })), sections: [],
    }), [all, withArchived]);
  },
  useBbNavigate: () => navigate,
  useSdk: () => sdk,
  useSettings: () => ({ values: useStore(settings), isLoading: false }),
  useSidebarSplitLayout: () => null,
  useSidebarThreadDraftIds: () => drafts,
};

Object.assign(globalThis, { __bbPluginRuntime: { react: React, reactDom: ReactDOM, jsxRuntime, clsx, tailwindMerge, sonner, zod, radixDialog, pluginSdkApp } });

const into = <T,>(list: T[]) => (entry: T) => void list.push(entry);
const app = {
  slots: {
    experimental_threadList: into(slots.list), experimental_threadHeaderTitle: into(slots.header), experimental_appOverlay: into(slots.overlay),
    navPanel: into(slots.nav), experimental_threadAction: into(slots.actions),
  },
  experimental_sidebarFooter: { register: into(slots.footer) },
  commands: { register() {} },
};

const Scope = ({ children, className }: { children: React.ReactNode; className?: string }) => <div className={className} data-bb-plugin={PLUGIN} data-bb-plugin-root="">{children}</div>;

function Stand() {
  const compact = React.useSyncExternalStore((cb) => { addEventListener("resize", cb); return () => removeEventListener("resize", cb); }, () => innerWidth < 640);
  const List = slots.list[0]!.component, Header = slots.header[0]!.component, Settings = slots.nav[0]!.component;
  const onNavigate = React.useCallback(() => undefined, []);
  return (
    <ActionDataProvider>
      <div className="stand">
        {view === "settings" ? null : (
          <nav className="stand-side" aria-label="Threads">
            <Scope className="stand-list"><List activeThreadId="thr_2" activeProjectId="proj_2" isCompactViewport={compact} onNavigate={onNavigate} searchQuery="" /></Scope>
            {slots.footer.map((f) => <button key={f.id} type="button" className="stand-footer" data-footer={f.id} onClick={f.onActivate}>{f.label}</button>)}
          </nav>
        )}
        <main className="stand-main">
          <h1 className="stand-title">bb stand</h1>
          {view === "settings" ? <Scope><Settings /></Scope> : compact && view !== "style" ? null : <Scope><Header threadId="thr_2" projectId="proj_2" environment={null} /></Scope>}
        </main>
        {slots.overlay.map((o) => <Scope key={o.id}><o.component /></Scope>)}
      </div>
    </ActionDataProvider>
  );
}

const { default: setup } = await import(/* @vite-ignore */ new URL("/app.js", location.href).href);
setup(app);
const root = ReactDOMClient.createRoot(document.getElementById("root")!);
ReactDOM.flushSync(() => root.render(<Stand />));
if (view === "archive") slots.footer[0]!.onActivate();
if (view === "style") setTimeout(() => document.querySelector<HTMLElement>("main button")?.click(), 50);

/** One thread of the list gets a new activity time, as bb does while an agent works. */
const step = (i: number) => {
  const working = threads.get().filter((t) => t.status === "active");
  const target = working[i % working.length]!;
  patch(target.id, { updatedAt: target.updatedAt + 1000 });
};
const live = Number(query.get("live") ?? 0);
if (live > 0) { let i = 0; setInterval(() => step(i++), live); }

/** For `count` updates of one thread each: time in ms (layout included) and the number of rows that rendered. */
Object.assign(window, {
  standUpdate(count: number): { ms: number; rows: number }[] {
    return Array.from({ length: count }, (_, i) => {
      rowRenders = 0;
      const from = performance.now();
      ReactDOM.flushSync(() => step(i));
      void document.body.offsetHeight;
      return { ms: performance.now() - from, rows: rowRenders };
    });
  },
});

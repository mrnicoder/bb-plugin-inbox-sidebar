// Stand-in for `@get-bb/plugin-sdk/app`: hooks answer from `sdk`, which a test fills before it renders.
import { createElement } from 'react';

const answered = (data) => ({ data, error: null, isLoading: false });
export const loading = { data: undefined, error: null, isLoading: true };
export const failed = (message) => ({ data: undefined, error: new Error(message), isLoading: false });
export { answered };

const never = () => new Promise(() => {});

/** `mutations`: a call per RPC method; `hosts` and `config`: the machine requests; `status`: of the thread list; `split`: the pane layout; `providers`: the installed ones. What a test leaves out never answers. */
export const sdk = {};
export function resetSdk() {
  Object.assign(sdk, {
    settings: { language: 'ru' },
    status: 'ready',
    split: null,
    threads: [],
    projects: [],
    providers: [],
    rpc: { prefs_get: loading, background_get: answered({}), peer_get: answered(null) },
    mutations: {},
    hosts: never,
    config: never,
  });
}
resetSdk();

const client = {
  threads: { markRead: never, markUnread: never, archive: never, unarchive: never },
  hosts: { list: () => sdk.hosts() },
  system: { config: () => sdk.config() },
  subscribe: () => () => {},
};
const navigate = { toCompose() {}, toThread() {}, openUrl() {} };
const noDrafts = new Set();

export const experimental_useRpcQuery = ({ method }) => sdk.rpc[method];
export const experimental_useRpcMutation = ({ method }) => ({ mutate: sdk.mutations[method] ?? never, error: null });
export const experimental_useServers = () => null;
export const experimental_useSidebarThreads = () => ({ status: sdk.status, threads: sdk.threads, projects: sdk.projects, experimental_archived: null });
export const useBbNavigate = () => navigate;
export const useSdk = () => client;
export const useSettings = () => ({ values: sdk.settings, isLoading: false });
export const useSidebarSplitLayout = () => sdk.split;
export const useSidebarThreadDraftIds = () => noDrafts;

export const experimental_useProviders = () => ({ providers: sdk.providers });

export const experimental_Icon = () => null;
export const experimental_ProviderIcon = () => null;

// bb draws the menus itself; here only the plugin's trigger and the fact that a row has a right-click menu matter.
export const experimental_ThreadActionsMenu = ({ trigger }) => trigger({ className: 'select-none' });
export const experimental_ThreadActionsContextMenu = ({ thread, children }) => createElement('div', { 'data-context-menu': thread.id }, children);

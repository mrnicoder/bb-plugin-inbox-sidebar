// Invented threads and projects for the stand. Deterministic: the same `n` gives the same list on every run.
import type { SidebarPrefs } from "../../lib/model.ts";
import { DEFAULT_PREFS } from "../../lib/model.ts";

const PROJECTS = ["atlas-web", "billing-api", "docs-site", "mobile-app", "infra", "design-system", "search", "data-pipeline", "support-bot", "landing", "analytics", "sandbox"];
const TITLES = [
  "Fix flaky checkout test", "Add dark theme to settings", "Move avatars to object storage", "Explain slow query in reports",
  "Обновить зависимости", "Почему падает сборка на CI", "Экспорт отчёта в CSV", "Rewrite onboarding copy and check every link in the welcome email",
  "Upgrade to the new router", "Investigate memory growth", "Draft release notes", "Проверить доступность формы входа",
];
const HOSTS = [{ id: "host_mac", name: "MacBook" }, { id: "host_vps", name: "build-server" }];

export const NOW = Date.now();
export const hosts = HOSTS.map((host, i) => ({ ...host, status: i === 0 ? "connected" : "disconnected", lastSeenAt: NOW - i * 3_600_000 }));
export const projects = PROJECTS.map((name, i) => ({ id: `proj_${i}`, name, isPersonal: false, href: `#/projects/${i}`, settingsHref: `#/projects/${i}/settings` }));

const idle = { workflows: 0, backgroundAgents: 0, backgroundCommands: 0, planMode: 0 };

function thread(i: number, archived: boolean) {
  const kind = archived ? "done" : i % 40 === 0 ? "needs" : i % 37 === 0 ? "failed" : i % 23 === 0 ? "working" : i % 19 === 0 ? "unread" : "done";
  const at = NOW - (i + 1) * 7 * 60_000;
  const title = `${TITLES[i % TITLES.length]} #${i}`;
  const projectId = `proj_${(i * 7) % PROJECTS.length}`;
  return {
    id: `${archived ? "arc" : "thr"}_${i}`, projectId, title, titleFallback: null, displayTitle: title,
    // Every ninth thread is a child of the previous thread of the same project.
    parentThreadId: !archived && i % 9 === 0 && i >= PROJECTS.length ? `thr_${i - PROJECTS.length}` : null,
    lifecycleOwnerThreadId: null, parentNotifications: "auto", sourceThreadId: null, sectionId: null, originKind: null, originPluginId: null,
    providerId: i % 2 === 0 ? "agent-a" : "agent-b",
    status: kind === "working" ? "active" : kind === "failed" ? "error" : "idle", runtimeStatus: kind === "working" ? "active" : "idle",
    queuedWork: i % 53 === 0 && i > 0 ? "waiting" : "none", hasPendingInteraction: kind === "needs", activity: idle,
    indicator: kind === "needs" ? "waiting-for-input" : kind === "failed" ? "unread-error" : kind === "unread" ? "unread-success" : "none", indicatorLabel: null,
    isUnread: kind === "unread" || kind === "failed", isPinned: false, pinnedAt: null, pinSortKey: null, isArchived: archived, archivedAt: archived ? at : null,
    href: `#/projects/${projectId}/threads/${i}`, isHidden: false, environment: null, host: HOSTS[i % 11 === 0 ? 1 : 0],
    createdAt: at - 86_400_000, updatedAt: at, lastReadAt: null, latestAttentionAt: at,
  };
}
export type StandThread = ReturnType<typeof thread>;

export const makeThreads = (n: number): StandThread[] => [
  ...Array.from({ length: n }, (_, i) => thread(i, false)),
  ...Array.from({ length: Math.ceil(n / 4) }, (_, i) => thread(i, true)),
];

export const prefs: SidebarPrefs = {
  ...DEFAULT_PREFS,
  pinned: ["proj_1"],
  hiddenProjects: ["proj_11"],
  expanded: ["proj_0", "proj_1", "proj_2"],
  postponed: { thr_19: { at: NOW, until: null } },
};
export const background = { thr_1: { tasks: 0, servers: 1 } };
export const drafts: ReadonlySet<string> = new Set(["thr_5"]);

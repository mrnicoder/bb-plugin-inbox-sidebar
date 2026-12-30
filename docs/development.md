# Development

## Setup

```bash
git clone https://github.com/mrnicoder/bb-plugin-inbox-sidebar
cd bb-plugin-inbox-sidebar
npm install
npm test            # node --test
npm run typecheck   # tsc --noEmit
npm run build       # bb plugin build → dist/
bb plugin install "$PWD"   # after changes: bb plugin reload inbox-sidebar
```

`bun run scripts/quality-serve.ts` serves the built plugin over invented data, without a real bb.

## Layout

| Path | What |
|---|---|
| `app.tsx` | Frontend entry: thread list, header title, overlay, thread actions |
| `server.ts` | Backend: preferences in `bb.storage.kv`, plugin settings, RPC, daily cleanup of old marks, finished child threads marked unread, the CLI |
| `background-server.ts` | Background task counts: ACP transcripts plus shell-tasks |
| `shell-tasks-server.ts` | Shell-tasks database, `lsof` and `ps`, Stop server |
| `peer-server.ts` | The second laptop, through its bb CLI |
| `lib/model.ts` | Pure logic: thread states, sections, tree, ordering |
| `lib/contract.ts` | RPC contract and validation of stored preferences |
| `lib/background.ts` | Transcript parsing, merging counts into threads |
| `lib/provider-icons.ts` | Provider icons (from `@lobehub/icons-static-svg`, MIT), matching by provider name, catalog search, CSS for the Provider Usage panel |
| `lib/peer.ts`, `lib/hosts.ts` | Second laptop mapping, machine tabs |
| `lib/nav.ts` | List keys and focus moves |
| `lib/thread-actions.ts`, `lib/menu-tips.ts` | Items in bb's thread menu and their tooltips |
| `lib/undo-store.ts`, `lib/view-store.ts`, `lib/style-store.ts` | State shared between surfaces |
| `lib/kept-store.ts` | Keeps the open thread in Waiting for you after it is read |
| `lib/i18n.ts` | English and Russian strings |
| `hooks/` | React hooks: preferences, limits, language, machines, second laptop, thread actions |
| `components/` | React components |
| `scripts/` | A stand with invented data for measuring the built plugin |
| `tests/` | `node --test` suites |

The plugin uses experimental bb SDK APIs (`experimental_threadList`, `experimental_useSidebarThreads`, `experimental_threadHeaderTitle`, `experimental_sidebarFooter`, `experimental_ThreadActionsMenu` and others). A bb update can change them. If the sidebar falls back to bb's own list after an update, raise `@get-bb/plugin-sdk` in `package.json`, run `npm install` and `npm run typecheck`, and fix what it reports.

## Servers

A thread whose shell-tasks task listens on a TCP port has a **Stop server** button on its row. It sends `SIGTERM` to the process group of every server task of that thread. It touches only running tasks from the shell-tasks database that belong to this thread and this machine, whose process group listens on a TCP port and whose process is a shell-tasks supervisor. The supervisor ignores `SIGTERM`, records the result once the rest of its group is gone, and exits.

The plugin waits up to 8 seconds for the other processes of each group. What still runs then gets `SIGKILL`, one process at a time, for example a Playwright script that closes its browser on `SIGTERM` and keeps running. A process gets it only if it is in the signalled group, belongs to the same user and did not start before the task. The supervisor never gets it. After up to 2 more seconds the button tells you whether the processes exited.

"This machine" is the one that runs the bb server. Tasks of other machines count as plain background tasks. Recognising servers needs `lsof`; without it all tasks count as plain ones, the bb log says so once, and nothing can be stopped from here.

## Second laptop

**A second laptop** is off until you run `bb inbox-sidebar peer set <https url>`. The plugin then runs the bb CLI from `~/.bb-machines/<host>`, and that CLI talks to the bb server at your address:

- It reads that server's threads, machines, projects and Inbox Sidebar preferences. Threads refresh about every 20 seconds while the sidebar is visible, the rest every 2 minutes. A copy with up to 300 threads stays in the plugin's storage.
- It sends what you do to that laptop's threads and projects: marks, pins, order and icons, archive, unarchive, read, unread, and which thread or project to open next.

`bb inbox-sidebar peer` shows the state; `bb inbox-sidebar peer off` turns it off and deletes the copy.

## Rollback

Versions from December 2026 on store «Later» in a new format. An older version cannot read it: its sidebar loses the settings.

1. Before you install the new version, run `bb inbox-sidebar export /absolute/path/backup.json` on the old one.
2. To roll back, install the old build, then run `bb inbox-sidebar import /absolute/path/backup.json`.
3. No backup: run `bb inbox-sidebar reset` on the new version, before you install the old build. The old build has no `reset`. It restores the defaults and loses pins, order and «Later».

The new version imports a file that the old version exported.

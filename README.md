<div align="center">

# Inbox Sidebar for bb

**Ten agents are running. One of them is waiting for you. This sidebar shows which one.**

[![bb marketplace](https://img.shields.io/badge/bb_marketplace-Inbox_Sidebar-3e63dd)](https://getbb.app/marketplace/inbox-sidebar)
[![Release](https://img.shields.io/github/v/tag/mrnicoder/bb-plugin-inbox-sidebar?label=release&color=30a46c)](https://github.com/mrnicoder/bb-plugin-inbox-sidebar/tags)
[![bb 0.50+](https://img.shields.io/badge/bb-0.50%2B-6f6f6f)](https://getbb.app)
[![MIT](https://img.shields.io/badge/license-MIT-6f6f6f)](LICENSE)

**English** · [Русский](README.ru.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/hero-dark.png">
  <img src="docs/screenshots/hero-light.png" width="900" alt="bb with Inbox Sidebar: threads that wait for you on top, then drafts, working threads, servers and a tree of projects. Child threads sit under their parents; the current project and the open thread are highlighted in the project colour">
</picture>

</div>

```bash
bb plugin install inbox-sidebar
```

[bb](https://getbb.app) lists threads by time. That works for three threads. With a dozen agents across five projects, the question you have to answer sinks under runs that finished an hour ago.

Inbox Sidebar sorts threads by **what they need from you**. Questions, approvals and failed runs go to the top. Running work gets its own block. Everything else folds into a quiet tree of projects.

<a href="docs/demo.mp4"><img src="docs/demo.gif" width="900" alt="Demo: a question moves a thread to the top, then Later and Undo, Close, projects, icons, machine tabs, Stop server and list keys"></a>

The same demo as [video](docs/demo.mp4), 82 seconds. Projects and threads in it are invented.

## Where each thread goes

| Section | What lands there |
|---|---|
| **Waiting for you** | The agent asks a question or needs an approval, the turn failed, or the thread finished and you have not read it. Postponed threads wait at the bottom with a clock. A finished or failed thread you open stays here until you open another one. |
| **Drafts** | You typed a message and did not send it, or a message waits in bb's queue. |
| **Working** | The agent runs a turn, a background command, a subagent or a workflow. |
| **Servers** | The thread is quiet, but a server it started still listens on a port. |
| **Recent** | Finished threads and everything from **Waiting for you**, latest first. Collapsed until you open it. |
| **Projects** | All other threads, one group per project. Pinned projects stay on top. |
| **Hidden** | Projects you put out of sight, one click away. |

Child threads in **Waiting for you** and **Working** sit under their parent. If the parent itself is not in the section, its title heads the group; click it to fold the group.

The mark in front of a title tells you why the thread is there:

| Mark | Meaning |
|---|---|
| `?` | A question, an approval or a plan to accept |
| `!` | The turn failed |
| dot | Finished, not read yet |
| ring | Working |
| clock | Postponed |
| pencil | Draft not sent |
| arrow | A message waits in bb's queue; a coloured arrow means it was not sent |

## Clear the list the way you clear mail

<img src="docs/screenshots/later.png" width="760" alt="Thread menu with Later, Close and Project icon and colour, and the Undo bar at the bottom">

- **Later** moves a thread to the bottom with a clock. It stays there until the agent asks you something, the run fails or the thread runs again.
- **Close** marks a finished thread read and sends it back to its project.
- **Archive** puts it away. The archive opens from the sidebar footer.
- **Undo** stays on screen for 8 seconds after each of them, or press `Z`.

You find the same actions on the row, in the right-click menu and in the thread header.

## Go from question to question without the mouse

| Shortcut | Action |
|---|---|
| `Mod+Shift+J` | Open the next thread that needs you |
| `Mod+Shift+H` | Later |
| `Mod+Shift+E` | Close |
| `Mod+Shift+Y` | Archive |

`Mod` is Cmd on a Mac and Ctrl elsewhere. You can rebind all four in bb. With the focus in the list, `J`/`K` or the arrows move, `Enter` opens, `E` closes, `H` postpones. The keys work in a Russian layout too.

## Use the bar above the thread

<img src="docs/screenshots/header.png" width="760" alt="The bar above a thread, with five numbered parts; the agent logo is in the brand's colour">

The plugin also replaces the title at the top of an open thread. From left to right:

| | Part | What it does |
|---|---|---|
| **1** | Project icon and name | Shows the project of this thread. Click to change the project's icon and colour. |
| **2** | **+** | Starts a new thread in the same project. |
| **3** | Thread title | Click to rename the thread. `Enter` or a click elsewhere saves, `Esc` cancels. |
| **4** | Agent logo | Shows which agent provider runs this thread, in the brand's colours. An `API` badge marks an API connection. Hover to read its name. |
| **5** | **⋯** | Opens the thread menu: bb's own actions plus **Later**, **Close** and **Project icon and colour**. **Close** is there while the thread is unread, failed or postponed, and while it stays in Waiting for you after you opened it. |

Rename a thread without leaving it:

<img src="docs/screenshots/header-rename.png" width="760" alt="The thread title turned into a text field">

The menu behind **⋯**:

<img src="docs/screenshots/header-menu.png" width="420" alt="Thread menu opened from the bar, with Later, Close and Project icon and colour">

On a phone the project name hides to make room for the title. The icon stays, and a tap on it opens the same dialog.

## See your machines and stop forgotten servers

<img src="docs/screenshots/machines.png" width="760" alt="Tabs for two machines and a Stop server button on a thread row">

With two or more machines connected to bb, tabs above the list filter threads by machine and count the questions and failed runs on each one. Pick a machine that is offline, and a banner says since when and how many threads were working there.

An agent started a dev server and moved on? The thread shows up in **Servers**, and **Stop server** ends it. The button finds servers started through bb's shell-tasks plugin on the machine that runs the bb server, and it needs `lsof`.

## Make it yours

### Give each project an icon and a colour

<img src="docs/screenshots/style.png" width="760" alt="Icon and colour dialog">

Open the dialog from the bar above a thread, from the palette button on a project row, or from a thread's menu. Pick one of 80 icons and 12 colours; each click saves. Icons that another project already uses look faded, and the tooltip names that project. **Reset** brings the automatic icon back.

### Put projects in your order

<img src="docs/screenshots/project-row.png" width="420" alt="Projects in the sidebar: pinned ones on top, the current project highlighted with its open thread under it, buttons on the hovered row, the Hidden section below">

The project of the open thread is highlighted in its own colour, and the open thread gets a lighter tint with a stripe on the left. You can turn off the stripe and set how strong each highlight is with a slider in the settings; the same percentage gives the same brightness. While that project is collapsed, the open thread still shows under it as a single row.

Hover a project row to see its buttons. On a phone they show while the project is open:

- **New thread** starts a thread in this project.
- **Hide** moves the project to **Hidden**, at the bottom of the list. The same button there brings it back.
- **Icon and colour** opens the dialog above.
- **Pin** keeps the project on top.

Drag projects to change their order; pinned ones move among the pinned. Drag threads inside a project the same way. Dragging needs a mouse, an empty filter and the **All** machine tab.

### Choose how much the list shows

<img src="docs/screenshots/settings.png" width="760" alt="Settings page of Inbox Sidebar">

Open the plugin's icon in bb's left rail. Changes apply at once. A **Reset** button appears next to what you changed, and **Reset all** at the bottom brings back every default.

| Setting | Values | Default | What changes |
|---|---|---|---|
| Language | Auto, English, Русский | Auto | Auto follows your browser. |
| Threads in an open project | 0–50 | 3 | Finished threads fill the project up to this number before **More**. Threads that wait or work always show and count towards it. The open thread always shows, even past the limit. The archive uses the same limit. |
| Highlight the current project | on, off | on | The project of the open thread gets a background in its icon colour. If that project is collapsed, the open thread shows under it. |
| Highlight the open thread | on, off | on | The row of the open thread gets a tint in its project colour. Off: a grey background. |
| Stripe on the open thread | on, off | on | A stripe in the project colour at the left edge of the row. Shows only while **Highlight the open thread** is on. |
| Project highlight strength | 2–40% | 16% | How bright the background of the current project is. |
| Thread highlight strength | 2–40% | 9% | How bright the background of the open thread is. The same percentage as for the project gives the same brightness. A preview under the sliders shows the project and the thread together. |
| Rows in Waiting for you | 1–200 | 10 | Rows in Waiting for you before **More**. The open thread always shows, even past the limit. |
| Rows in Working | 1–200 | 10 | The same, for Working. |
| Rows in other sections | 1–200 | 10 | Rows in Drafts and in Servers before **More**. |
| Rows in Recent | 1–200 | 5 | Rows in Recent before **More**. |
| Show finished child threads | on, off | on | A child thread that finishes its work becomes unread and moves to Waiting for you, under its parent. |
| «More» step | 1–200 | 10 | Rows that each **More** click adds. |
| Sections: Show | on, off per section | on | Takes a section off the list. |
| Sections: Collapse | on, off per section | on for Recent and Hidden | A collapsed section opens with a click on its header and folds again after you reload bb. |
| Sections: Order | arrows | as in the table at the top | Moves a section up or down. |
| Updated provider icons | on, off | on | Coloured provider logos in the bar above a thread and in bb's Provider Usage panel. Off: bb's own logos. |

<img src="docs/screenshots/settings-sections.png" width="420" alt="Sections group on the settings page: Show, Collapse and Order for every section">

A few setups to start from:

| You want | Set |
|---|---|
| Only what needs you | Collapse Working, Servers and Projects |
| Your finished threads always in sight | Uncheck **Collapse** for Recent and raise its rows to 20 |
| Long projects without **More** clicks | Threads in an open project: 50 |
| Projects that show only live threads | Threads in an open project: 0 |

You can rebind the four shortcuts above in bb.

### Pick the provider icons

<img src="docs/screenshots/provider-icons.png" width="760" alt="Settings page: Provider icons with bb's logo next to the new one for each of your providers, and below it the catalog of all 98 icons">

The plugin matches an icon to each of your agent providers by name. Under **Provider icons** you see bb's logo next to the new one. **Choose** opens the list to pick another icon, and **Auto** brings the automatic one back. A provider the plugin does not know keeps bb's logo.

The catalog at the bottom of the page shows all 98 icons, API variants included. Its search also takes brand names, such as «Hugging Face» or «Codex».

### Keep your setup

Pins, order, icons, postponed threads, the order and visibility of sections and the provider icons you picked live on your bb server, so your phone and your laptop show the same sidebar. Save them to a file and load it back when you need it. The file does not include the other settings from the table above. Use absolute paths, because the bb server runs the command:

```bash
bb inbox-sidebar export /absolute/path/inbox-sidebar.json
bb inbox-sidebar import /absolute/path/inbox-sidebar.json   # replaces the current ones
```

## Install

You need bb 0.50 or newer. No account, no API key.

Find **Inbox Sidebar** in bb's plugin store, or run:

```bash
bb plugin install inbox-sidebar
```

Straight from GitHub, with updates:

```bash
bb plugin install "git:https://github.com/mrnicoder/bb-plugin-inbox-sidebar@semver:^0.6.0"
```

An install pinned to `^0.5.0` or older does not move to 0.6 by itself: run the install command again.

bb switches to the first thread-list plugin you install. If you have several, choose this one:

```bash
bb settings ui set sidebar.threadListProvider inbox-sidebar/sidebar
```

To get bb's own list back, run `bb plugin disable inbox-sidebar`. Your threads stay as they are.

## What it reads and what it sends

The plugin has no telemetry. By default it opens no network connection of its own.

| It uses | Why |
|---|---|
| bb's thread list | To sort it |
| Agent transcripts in `~/.claude/projects` and the thread's session id from bb, only for threads of ACP providers | To count background tasks that still run. It keeps the number, not the text. |
| The shell-tasks database in `~/.bb`, read-only, and `~/.bb/host-id` | To count running tasks on this machine |
| `~/.bb-machines/<host>/host-id`, only with a second laptop set up | To tell the two machines apart |
| The last turn event of a child thread that stopped working | To mark the thread unread only if it finished its turn. With **Show finished child threads** off, the plugin does not read it. |
| `lsof` and `ps` | To find servers and to check a process before stopping it |

- **Stop server** sends `SIGTERM` to that thread's server tasks only, after it checks that each one is a shell-tasks process. A process that still runs after 8 seconds gets `SIGKILL`; the shell-tasks supervisor never does, so it can record the result.
- An optional second-laptop link is off until you run `bb inbox-sidebar peer set <https url>`. It connects to the address you give it. [What it exchanges](docs/development.md#second-laptop).
- Once bb itself starts to report background tasks of ACP threads, the plugin sends you one notice through bb's `push-notifications` plugin, with a thread id in it.

## Good to know

- The interface is in English and Russian and follows your browser language.
- The plugin uses experimental bb APIs, so a bb update can break it. If bb's own list comes back after an update, look for a new version with `bb plugin outdated` or [open an issue](https://github.com/mrnicoder/bb-plugin-inbox-sidebar/issues).

## Contribute

Bug reports and pull requests are welcome. [docs/development.md](docs/development.md) covers the setup, the code layout and rollback.

[MIT](LICENSE)

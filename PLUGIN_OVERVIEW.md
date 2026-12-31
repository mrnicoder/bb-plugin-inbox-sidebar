bb lists threads by time. With a dozen agents running, the question you have to answer sinks under runs that finished an hour ago. Inbox Sidebar replaces the thread list and sorts it by what each thread needs from you.

## What you get

- **Waiting for you** on top: questions, approvals, failed runs and finished threads you have not read.
- **Drafts, Working, Servers and Recent** in their own sections. All other threads fold into one group per project.
- **Child threads** sit under their parent in Waiting for you and Working. A child thread that finishes its work shows up in Waiting for you; you can turn that off.
- **Your layout:** put the sections in your own order, hide the ones you do not need, and set how strong the highlight of the open project and of the open thread is, each with its own slider.
- **Coloured provider logos** in the bar above a thread and in bb's Provider Usage panel, with an API badge for API connections. Pick another icon by hand from a catalog of 98.
- **Later** postpones a thread until it asks you, fails or runs again. **Close** clears a finished one. Undo stays on screen for 8 seconds.
- **Mod+Shift+J** opens the next thread that needs you. Later, Close and Archive have shortcuts too, and you can rebind them.
- **Machine tabs** filter threads when two or more machines are connected.
- **Stop server** ends a dev server that an agent left running.
- **A bar above each thread** shows its project and agent provider, starts a new thread in the same project and renames the thread in place.
- **80 icons and 12 colours** for projects. Pin, hide and drag them into your own order.

Pins, order, icons, postponed threads and the section layout live on your bb server, so every device shows the same sidebar. The interface is in English and Russian.

## Requirements

- bb 0.50 or newer. No account, API key or paid service.
- Stop server works for tasks of the shell-tasks plugin on the machine that runs the bb server, and needs `lsof`.
- The plugin uses experimental bb APIs, so a bb update can require a new version.

## What it reads

The plugin has no telemetry. To count background tasks it reads the shell-tasks database and, for ACP threads only, agent transcripts on the bb server. It keeps the number, not the text. When a child thread stops working, it reads that thread's last turn event from bb to see whether the turn finished. An optional link to a second laptop's bb server is off until you set its address.

The full list, the settings and the source are on [GitHub](https://github.com/mrnicoder/bb-plugin-inbox-sidebar).

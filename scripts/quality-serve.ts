// Serves the built plugin (dist/app.js, dist/app.css) inside a stand-in for bb, with invented data.
//   bun run scripts/quality-serve.ts            prints the address
//   QUALITY_SESSION=<file> bun run …            also writes {origin, pages} there, for the /quality measurements
// Nothing here talks to a real bb. Runs until SIGTERM.
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const dist = process.env.QUALITY_DIST ?? join(root, "dist");

const host = await Bun.build({
  entrypoints: [join(import.meta.dir, "quality-stand/host.tsx")],
  target: "browser",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
if (!host.success) throw new AggregateError(host.logs, "the stand did not build");
const hostJs = await host.outputs[0]!.text();

const css = `
/* The first layer is the weakest: the plugin's own utilities must win over the reset, as in the real app. */
@layer stand-reset {
  *, ::before, ::after { box-sizing: border-box; border: 0 solid var(--border); margin: 0; padding: 0; }
  button, input, select { font: inherit; color: inherit; background: transparent; }
  button { cursor: pointer; }
  a { color: inherit; }
}
html { font: 16px/1.5 system-ui, sans-serif; }
body { background: var(--background); color: var(--foreground); }
.stand { display: flex; height: 100dvh; }
.stand-side { display: flex; flex-direction: column; width: 300px; background: var(--sidebar); border-right: 1px solid var(--border); }
.stand-list { display: flex; flex-direction: column; flex: 1; min-height: 0; }
.stand-footer { padding: 6px 12px; text-align: left; font-size: 13px; }
.stand-main { flex: 1; min-width: 0; padding: 8px 12px; overflow: auto; }
.stand-title { font-size: 13px; font-weight: 500; }
.stand-menu { min-width: 200px; padding: 4px; background: var(--popover); color: var(--popover-foreground); border: 1px solid var(--border); border-radius: 8px; }
.stand-item { padding: 4px 8px; font-size: 13px; }
@media (max-width: 639px) { .stand-side { width: 100%; } .stand-side + .stand-main { display: none; } }
`;

const page = (dark: boolean) => `<!doctype html>
<html lang="ru"${dark ? ' class="dark"' : ""}><head><meta charset="utf-8"><title>Inbox Sidebar stand</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">
<link rel="stylesheet" href="/theme.css"><style>${css}</style><link rel="stylesheet" href="/app.css"></head>
<body><div id="root"></div><script type="module" src="/host.js"></script></body></html>`;

const js = { headers: { "content-type": "text/javascript; charset=utf-8" } };
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    switch (url.pathname) {
      case "/": return new Response(page(url.searchParams.has("dark")), { headers: { "content-type": "text/html; charset=utf-8" } });
      case "/host.js": return new Response(hostJs, js);
      case "/app.js": return new Response(Bun.file(join(dist, "app.js")), js);
      case "/app.css": return new Response(Bun.file(join(dist, "app.css")));
      case "/theme.css": return new Response(Bun.file(join(import.meta.dir, "quality-stand/theme.css")));
      default: return new Response("not found", { status: 404 });
    }
  },
});

const origin = `http://127.0.0.1:${server.port}`;
const row = "[data-bbs-row]";
const pages = [
  { name: "sidebar", path: "/?live=1000", ready: row },
  { name: "sidebar-dark", path: "/?dark", ready: row },
  { name: "archive", path: "/?view=archive", ready: "h3" },
  { name: "settings", path: "/?view=settings", ready: "fieldset" },
  { name: "style", path: "/?view=style", ready: "[role=dialog]" },
].map((entry) => ({ ...entry, state: {} }));
if (process.env.QUALITY_SESSION) await Bun.write(process.env.QUALITY_SESSION, JSON.stringify({ origin, pages }));
console.log(origin);
process.on("SIGTERM", () => { server.stop(true); process.exit(0); });

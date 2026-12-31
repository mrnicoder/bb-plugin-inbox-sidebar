import type { Host } from "../lib/hosts.ts";

// State colours as CSS variables with light and dark values. The dark values
// apply under an ancestor with the `dark` class: bb's own components use the
// Tailwind `dark:` variant (class strategy), as seen in Agent Inbox.
const CSS = `
.bbs-root {
  --bbs-needs: #cd252b; --bbs-failed: #d9600a; --bbs-working: #1a73e8;
  --bbs-unread: #1f9d55; --bbs-postponed: #7c4dce;
  --bbs-tint: calc(16% * var(--bbs-strength, 1)); --bbs-tint-hover: calc(24% * var(--bbs-strength, 1));
  --bbs-thread-tint: calc(9% * var(--bbs-thread-strength, 1)); --bbs-thread-tint-hover: calc(14% * var(--bbs-thread-strength, 1));
}
.dark .bbs-root, .bbs-root.dark {
  --bbs-needs: #ff6369; --bbs-failed: #ff9142; --bbs-working: #5aa2ff;
  --bbs-unread: #4cc38a; --bbs-postponed: #b794f4;
  --bbs-tint: calc(22% * var(--bbs-strength, 1)); --bbs-tint-hover: calc(28% * var(--bbs-strength, 1));
  --bbs-thread-tint: calc(12% * var(--bbs-thread-strength, 1)); --bbs-thread-tint-hover: calc(17% * var(--bbs-thread-strength, 1));
}
.bbs-root[data-highlight="soft"] { --bbs-strength: 0.55; }
.bbs-root[data-highlight="strong"] { --bbs-strength: 1.8; }
.bbs-root[data-thread-highlight="soft"] { --bbs-thread-strength: 0.55; }
.bbs-root[data-thread-highlight="strong"] { --bbs-thread-strength: 1.8; }
.bbs-s-needs { --bbs-c: var(--bbs-needs); }
.bbs-s-failed { --bbs-c: var(--bbs-failed); }
.bbs-s-working { --bbs-c: var(--bbs-working); }
.bbs-s-unread { --bbs-c: var(--bbs-unread); }
.bbs-s-postponed { --bbs-c: var(--bbs-postponed); }
.bbs-host-dot {
  flex-shrink: 0; width: 6px; height: 6px; border-radius: 50%;
  background: var(--bbs-needs);
}
.bbs-host-dot[data-status="connected"] { background: var(--bbs-unread); }
.bbs-ring {
  box-sizing: border-box; width: 12px; height: 12px; border-radius: 9999px;
  border: 2px solid color-mix(in srgb, var(--bbs-c) 30%, transparent);
  border-top-color: var(--bbs-c);
}
.bbs-project-current { background: color-mix(in srgb, var(--bbs-project) var(--bbs-tint), transparent); }
@media (hover: hover) {
  .bbs-project-current:hover { background: color-mix(in srgb, var(--bbs-project) var(--bbs-tint-hover), transparent); }
}
.bbs-thread-current { background: color-mix(in srgb, var(--bbs-project) var(--bbs-thread-tint), transparent); }
@media (hover: hover) {
  .bbs-thread-current:hover { background: color-mix(in srgb, var(--bbs-project) var(--bbs-thread-tint-hover), transparent); }
}
.bbs-thread-stripe { box-shadow: inset 3px 0 0 var(--bbs-project); }
@keyframes bbs-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: no-preference) {
  .bbs-ring { animation: bbs-spin 0.9s linear infinite; }
}
`;

export function SidebarStyles() {
  return <style>{CSS}</style>;
}

export function HostStatusDot({ status }: { status: Host["status"] }) {
  return <span aria-hidden="true" className="bbs-host-dot" data-status={status} />;
}

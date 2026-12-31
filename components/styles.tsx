import type { CSSProperties } from "react";
import type { Host } from "../lib/hosts.ts";

// State colours as CSS variables with light and dark values. The dark values
// apply under an ancestor with the `dark` class: bb's own components use the
// Tailwind `dark:` variant (class strategy), as seen in Agent Inbox.
const CSS = `
.bbs-root, .bbs-preview {
  --bbs-needs: #cd252b; --bbs-failed: #d9600a; --bbs-working: #1a73e8;
  --bbs-unread: #1f9d55; --bbs-postponed: #7c4dce;
  --bbs-theme-factor: 1;
  --bbs-project-tint: calc(1% * var(--bbs-project-level) * var(--bbs-theme-factor)); --bbs-project-tint-hover: calc(var(--bbs-project-tint) + 6%);
  --bbs-thread-tint: calc(1% * var(--bbs-thread-level) * var(--bbs-theme-factor)); --bbs-thread-tint-hover: calc(var(--bbs-thread-tint) + 6%);
}
.dark .bbs-root, .bbs-root.dark, .dark .bbs-preview {
  --bbs-needs: #ff6369; --bbs-failed: #ff9142; --bbs-working: #5aa2ff;
  --bbs-unread: #4cc38a; --bbs-postponed: #b794f4;
  --bbs-theme-factor: 1.35;
}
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
.bbs-project-current { background: color-mix(in srgb, var(--bbs-project) var(--bbs-project-tint), transparent); }
@media (hover: hover) {
  .bbs-project-current:hover { background: color-mix(in srgb, var(--bbs-project) var(--bbs-project-tint-hover), transparent); }
}
.bbs-thread-current { background: color-mix(in srgb, var(--bbs-project) var(--bbs-thread-tint), transparent); }
@media (hover: hover) {
  .bbs-thread-current:hover { background: color-mix(in srgb, var(--bbs-project) var(--bbs-thread-tint-hover), transparent); }
}
.bbs-thread-stripe { box-shadow: inset 3px 0 0 var(--bbs-project); }
.bbs-range { appearance: none; background: transparent; cursor: pointer; touch-action: pan-y; outline: none; }
.bbs-range::-webkit-slider-runnable-track {
  height: 6px; border-radius: 9999px;
  /* The filled part ends under the middle of the thumb (20px wide). */
  background: linear-gradient(to right, var(--foreground) calc(10px + (100% - 20px) * var(--bbs-fill)), var(--border) 0);
}
.bbs-range::-moz-range-track { height: 6px; border-radius: 9999px; background: var(--border); }
.bbs-range::-moz-range-progress { height: 6px; border-radius: 9999px; background: var(--foreground); }
.bbs-range::-webkit-slider-thumb {
  appearance: none; box-sizing: border-box; width: 20px; height: 20px; margin-top: -7px;
  border: 2px solid var(--foreground); border-radius: 50%; background: var(--background);
}
.bbs-range::-moz-range-thumb {
  box-sizing: border-box; width: 20px; height: 20px;
  border: 2px solid var(--foreground); border-radius: 50%; background: var(--background);
}
.bbs-range:focus-visible::-webkit-slider-thumb { outline: 2px solid var(--ring); outline-offset: 2px; }
.bbs-range:focus-visible::-moz-range-thumb { outline: 2px solid var(--ring); outline-offset: 2px; }
@keyframes bbs-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: no-preference) {
  .bbs-ring { animation: bbs-spin 0.9s linear infinite; }
}
`;

/** The highlight levels for a `.bbs-root` or `.bbs-preview`: both tints are one formula, so equal levels give equal colours. */
export const levelVars = (project: number, thread: number) => ({ "--bbs-project-level": project, "--bbs-thread-level": thread }) as CSSProperties;

export function SidebarStyles() {
  return <style>{CSS}</style>;
}

export function HostStatusDot({ status }: { status: Host["status"] }) {
  return <span aria-hidden="true" className="bbs-host-dot" data-status={status} />;
}

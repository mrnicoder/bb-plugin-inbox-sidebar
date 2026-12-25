import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useT } from "../hooks/useT.ts";
import { useUndoEntry } from "../hooks/useUndo.ts";
import { isTypingTarget } from "../lib/nav.ts";
import { usePortalScopeProps } from "../lib/portal-scope.ts";
import { undoStore } from "../lib/undo-store.ts";

/**
 * The one undo bar for every entry point (row, thread menu, commands, phone). App-wide, so it shows
 * whether or not the thread list is mounted. Hovering or focusing it pauses the countdown; Z undoes.
 */
export function UndoBar() {
  const entry = useUndoEntry();
  const t = useT();
  const scope = usePortalScopeProps()["data-bb-plugin"];
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      // `code` keeps Z working on a Russian layout.
      if (event.code !== "KeyZ" && event.key.toLowerCase() !== "z") return;
      if (isTypingTarget(event.target as HTMLElement | null) || undoStore.current() === null) return;
      event.preventDefault();
      undoStore.undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // A bar that unmounts under the pointer or focus never sees the leave event.
  useEffect(() => {
    if (entry === null) {
      undoStore.hold("hover", false);
      undoStore.hold("focus", false);
    }
  }, [entry]);
  if (entry === null) return null;
  // Portal to body: the bar is fixed to the viewport, a sidebar ancestor must not clip or cover it.
  // The wrapper carries the plugin scope the plugin's CSS is limited to.
  return createPortal(
    <div data-bb-plugin={scope}>
      <div
        role="status"
        onPointerEnter={() => undoStore.hold("hover", true)}
        onPointerLeave={() => undoStore.hold("hover", false)}
        onFocus={() => undoStore.hold("focus", true)}
        onBlur={() => undoStore.hold("focus", false)}
        className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-md border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md"
      >
        <span>{entry.label}</span>
        <button type="button" className="flex items-center gap-1.5 rounded px-1.5 py-0.5 font-medium hover:bg-accent" onClick={() => undoStore.undo()}>
          {t.undo}
          <kbd className="rounded border px-1 text-[10px] leading-4 text-muted-foreground">Z</kbd>
        </button>
      </div>
    </div>,
    document.body,
  );
}

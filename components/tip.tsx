import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { menuTipPosition, scrollMovesAnchor } from "../lib/menu-tips.ts";
import { usePortalScopeProps } from "../lib/portal-scope.ts";

/** The pointer must rest this long on a button before its label shows. */
export const TIP_DELAY_MS = 700;

const GAP = 4;

/**
 * The tip's look and its portal, shared by the row buttons (`Tip`) and the host thread menu (components/menu-tips.tsx).
 * `side="bottom"`: centred under the anchor, one line. `side="right"` (menu items, `menu` = the whole menu's rect): a wrapped
 * popover-style card at the menu's right edge, mirrored to its left side when it does not fit (see menuTipPosition).
 * Portal to body: a sidebar ancestor makes its own stacking context, which put the tip under the chat panel.
 * The plugin's CSS is scoped to `[data-bb-plugin=<id>]`, so the portal content sits in a wrapper with that attribute.
 */
export function TipBubble({ label, anchor, side, menu }: { label: string; anchor: DOMRect; side: "bottom" | "right"; menu?: DOMRect }) {
  const ref = useRef<HTMLSpanElement>(null);
  const scope = usePortalScopeProps()["data-bb-plugin"];
  // Placed before paint: the width is only known once the text is rendered.
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const { width } = el.getBoundingClientRect();
    if (side === "right" && menu !== undefined) {
      const pos = menuTipPosition(anchor, menu, width, window.innerWidth);
      el.style.left = `${pos.left}px`;
      el.style.top = `${pos.top}px`;
      return;
    }
    el.style.left = `${anchor.left + anchor.width / 2 - width / 2}px`;
    el.style.top = `${anchor.bottom + GAP}px`;
  }, [label, anchor, side, menu]);
  const look =
    side === "right"
      ? "max-w-[220px] whitespace-normal rounded-lg px-3 py-2 text-[13px] leading-[1.35]"
      : "whitespace-nowrap rounded-md px-2 py-1 text-xs";
  return createPortal(
    <div data-bb-plugin={scope}>
      <span
        ref={ref}
        role="tooltip"
        className={`pointer-events-none fixed z-50 border bg-popover text-popover-foreground shadow-md ${look}`}
      >
        {label}
      </span>
    </div>,
    document.body,
  );
}

/**
 * Delayed tooltip for an icon-only button: shows after the mouse rests on it
 * for TIP_DELAY_MS, at once on keyboard focus; hides on leave, blur, press or
 * scroll. Touch never shows it.
 * Keep `aria-label` on the button itself; this is a visual hint only.
 */
export function Tip({ label, children }: { label: string; children: React.ReactNode }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wrap = useRef<HTMLSpanElement>(null);
  const cancel = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    setAnchor(null);
  };
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  // Only a scroll of the document or of a container that holds this button moves it away from the fixed tip.
  // Capture: scroll does not bubble. Scrolls elsewhere (e.g. a chat that keeps scrolling) leave the tip alone.
  const pending = anchor !== null;
  useEffect(() => {
    if (!pending) return;
    const onScroll = (event: Event) => {
      if (scrollMovesAnchor(event.target, wrap.current)) cancel();
    };
    window.addEventListener("scroll", onScroll, true);
    return () => window.removeEventListener("scroll", onScroll, true);
  }, [pending]);
  return (
    <span
      ref={wrap}
      className="relative inline-flex"
      onPointerEnter={(event) => {
        if (event.pointerType !== "mouse") return;
        // Measured when the tip shows, not on entry: the list may have scrolled while the pointer rested.
        const target = event.currentTarget;
        timer.current = setTimeout(() => setAnchor(target.getBoundingClientRect()), TIP_DELAY_MS);
      }}
      onPointerLeave={cancel}
      onPointerDown={cancel}
      onFocus={(event) => {
        // Keyboard focus only: a click focuses the button too, and pressing cancels the tip.
        if (event.target instanceof Element && event.target.matches(":focus-visible")) setAnchor(event.currentTarget.getBoundingClientRect());
      }}
      onBlur={cancel}
    >
      {children}
      {anchor === null ? null : <TipBubble label={label} anchor={anchor} side="bottom" />}
    </span>
  );
}

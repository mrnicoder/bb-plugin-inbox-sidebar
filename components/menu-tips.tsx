import { useEffect, useRef, useState } from "react";
import { useT } from "../hooks/useT.ts";
import { menuItemTip, sameTipItem, scrollMovesAnchor } from "../lib/menu-tips.ts";
import { TIP_DELAY_MS, TipBubble } from "./tip.tsx";

const ITEM = '[role="menuitem"]';
const MENU = '[role="menu"]';

interface Shown {
  label: string;
  anchor: DOMRect;
  menu: DOMRect;
}

/**
 * Delayed tooltips for our items in bb's own thread menu (row «…» and the dialog's top bar). The SDK has no tooltip
 * field on a menu item, so this reads the DOM: items are found by `[role="menuitem"]` whose text is one of our labels
 * (lib/menu-tips.ts); host items give null and are left alone. Same timing as `Tip`: 700 ms for a mouse, at once on
 * keyboard focus; hides on leave, press, blur, scroll of what holds the item. Mounted once as an app overlay.
 */
export function MenuTips() {
  const t = useT();
  const tRef = useRef(t);
  tRef.current = t;
  const [shown, setShown] = useState<Shown | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    // The tip belongs to the item's label: the host swaps the item elements while the pointer rests (see `current`).
    let anchor: Element | null = null;
    let anchorTip: string | null = null;
    let visible = false;
    let pointer: { x: number; y: number } | null = null;
    const hide = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      anchor = null;
      anchorTip = null;
      visible = false;
      setShown(null);
    };
    const tipFor = (item: Element) => menuItemTip(item.textContent ?? "", tRef.current);
    const itemOf = (target: EventTarget | null) => (target instanceof Element ? target.closest(ITEM) : null);
    // The tip hangs off the whole menu, not the item: the nearest `[role="menu"]` ancestor.
    const show = (item: Element, label: string) => {
      const menu = item.closest(MENU);
      if (menu === null) return;
      visible = true;
      setShown({ label, anchor: item.getBoundingClientRect(), menu: menu.getBoundingClientRect() });
    };
    // The anchor, or when the host replaced it, the live item under the last pointer position or focus with the same tip.
    const current = (): Element | null => {
      if (anchor === null || anchorTip === null) return null;
      if (anchor.isConnected) return anchor;
      const atPointer = pointer === null ? null : itemOf(document.elementFromPoint(pointer.x, pointer.y));
      return sameTipItem([atPointer, itemOf(document.activeElement)], tipFor, anchorTip);
    };
    const remember = (event: PointerEvent) => {
      if (event.pointerType === "mouse") pointer = { x: event.clientX, y: event.clientY };
    };
    const onOver = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      remember(event);
      const item = itemOf(event.target);
      if (item === anchor) return;
      hide();
      const label = item === null ? null : tipFor(item);
      if (item === null || label === null) return;
      anchor = item;
      anchorTip = label;
      // Measured when the tip shows, not on entry: the menu may have scrolled, or the host swapped the item, while the pointer rested.
      timer = setTimeout(() => {
        timer = null;
        const live = current();
        if (live === null) hide();
        else {
          anchor = live;
          show(live, label);
        }
      }, TIP_DELAY_MS);
    };
    const onOut = (event: PointerEvent) => {
      if (anchor !== null && !(event.relatedTarget instanceof Node && anchor.contains(event.relatedTarget))) hide();
    };
    const onFocusIn = (event: FocusEvent) => {
      const item = itemOf(event.target);
      // Radix focuses the item under the mouse right after `pointerover`: that must not cancel the pending tip.
      if (item !== null && item === anchor) return;
      hide();
      const label = item === null ? null : tipFor(item);
      // Keyboard focus only: Radix also focuses the item under the mouse, and pressing cancels the tip.
      if (item === null || label === null || !item.matches(":focus-visible")) return;
      anchor = item;
      anchorTip = label;
      show(item, label);
    };
    document.addEventListener("pointerover", onOver, true);
    document.addEventListener("pointermove", remember, true);
    document.addEventListener("pointerout", onOut, true);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("focusin", onFocusIn, true);
    // Focus moving onto the anchor (Radix following the mouse) keeps the tip; any other focus loss hides it.
    const onFocusOut = (event: FocusEvent) => {
      if (anchor !== null && event.relatedTarget instanceof Node && anchor.contains(event.relatedTarget)) return;
      hide();
    };
    document.addEventListener("focusout", onFocusOut, true);
    // Only a scroll that moves the anchor hides the tip; the host's own scrolling elsewhere does not.
    const onScroll = (event: Event) => {
      if (scrollMovesAnchor(event.target, anchor)) hide();
    };
    window.addEventListener("scroll", onScroll, true);
    // A menu that closes removes its items under the pointer or focus, so no leave event comes.
    const observer = new MutationObserver(() => {
      if (anchor === null || anchor.isConnected) return;
      const live = current();
      if (live === null || anchorTip === null) return hide();
      anchor = live;
      if (visible) show(live, anchorTip);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      document.removeEventListener("pointerover", onOver, true);
      document.removeEventListener("pointermove", remember, true);
      document.removeEventListener("pointerout", onOut, true);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      window.removeEventListener("scroll", onScroll, true);
      if (timer !== null) clearTimeout(timer);
    };
  }, []);
  return shown === null ? null : <TipBubble label={shown.label} anchor={shown.anchor} side="right" menu={shown.menu} />;
}

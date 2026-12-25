// Which tooltip belongs to an item of bb's thread menu. Pure: the DOM side is components/menu-tips.tsx.
import type { Dict } from "./i18n.ts";

/**
 * The tooltip for a menu item with this visible text, or null when the item is not ours.
 * The texts are exactly the labels lib/thread-actions.ts registers, in the current language.
 */
export function menuItemTip(text: string, t: Dict): string | null {
  switch (text.trim()) {
    case t.postpone:
      return t.menuTipPostpone;
    case t.unpostpone:
      return t.menuTipUnpostpone;
    case t.close:
      return t.menuTipClose;
    case t.projectStyleMenu:
      return t.menuTipStyle;
    default:
      return null;
  }
}

/**
 * The host re-renders its menu and swaps the item elements under a resting pointer. Of the candidates (the item under
 * the last pointer position, the focused item; null = none), the first whose tip equals `tip` is the same menu item
 * again; none → null (the menu closed or the pointer moved on).
 */
export function sameTipItem<T>(candidates: readonly (T | null)[], tipOf: (item: T) => string | null, tip: string): T | null {
  for (const item of candidates) if (item !== null && tipOf(item) === tip) return item;
  return null;
}

/** How far the tip overlaps the menu edge, and rises above its item, in px. */
export const MENU_TIP_OVERLAP = 4;

interface Edges {
  left: number;
  right: number;
  top: number;
}

/**
 * Where a menu-item tip goes (fixed coordinates): its left edge at the menu's right edge minus the overlap;
 * mirrored to the menu's left side when it does not fit the viewport. The top is the item's top minus the overlap.
 */
export function menuTipPosition(item: Pick<Edges, "top">, menu: Pick<Edges, "left" | "right">, width: number, viewportWidth: number) {
  const fitsRight = menu.right - MENU_TIP_OVERLAP + width <= viewportWidth;
  return {
    left: fitsRight ? menu.right - MENU_TIP_OVERLAP : menu.left + MENU_TIP_OVERLAP - width,
    top: item.top - MENU_TIP_OVERLAP,
  };
}

/** True when a scroll event moved `anchor`: the document scrolled, or a container that holds it. */
export function scrollMovesAnchor(target: EventTarget | null, anchor: Node | null): boolean {
  if (anchor === null) return false;
  if (target === null || typeof (target as Node).contains !== "function") return true;
  return (target as Node).nodeType === 9 || (target as Node).contains(anchor);
}

// Pure helpers for keyboard navigation. No React, no SDK: shared by the UI and the tests.

/** The thread after `currentId` in `ids`, wrapping around; the first one when `currentId` is not in the list; null when there is nowhere to go. */
export function nextAfter(ids: readonly string[], currentId: string | null): string | null {
  if (ids.length === 0) return null;
  const at = currentId === null ? -1 : ids.indexOf(currentId);
  if (at === -1) return ids[0] ?? null;
  // The only waiting thread is the current one.
  if (ids.length === 1) return null;
  return ids[(at + 1) % ids.length] ?? null;
}

export type ListKeyAction = "next" | "prev" | "close" | "postpone";

/**
 * Keys of the thread list: arrows and J/K move, E closes, H postpones. Enter is the link's own.
 * `key` decides, so Dvorak works by letter; only a letter of a non-Latin alphabet falls to the physical key (`event.code`).
 */
export function listKeyAction(key: string, code: string): ListKeyAction | null {
  // \p{M}: on some layouts (Thai, Hindi) a letter key gives a combining sign.
  const nonLatinLetter = /^[\p{L}\p{M}]+$/u.test(key) && !/\p{Script=Latin}/u.test(key);
  switch (nonLatinLetter ? code.replace(/^Key/, "").toLowerCase() : key.toLowerCase()) {
    case "arrowdown":
    case "j":
      return "next";
    case "arrowup":
    case "k":
      return "prev";
    case "e":
      return "close";
    case "h":
      return "postpone";
    default:
      return null;
  }
}

/** Index to focus after one step; stays inside [0, count). -1 (nothing focused) enters from the matching end. */
export function stepIndex(count: number, current: number, action: "next" | "prev"): number {
  if (count <= 0) return -1;
  if (current < 0) return action === "next" ? 0 : count - 1;
  return Math.min(count - 1, Math.max(0, current + (action === "next" ? 1 : -1)));
}

/** The row to focus once row `index` of `count` is gone: the next one, else the previous one. */
export function neighborIndex(count: number, index: number): number | null {
  if (index + 1 < count) return index + 1;
  if (index - 1 >= 0) return index - 1;
  return null;
}

/** A text field or editable area: single-key shortcuts must not fire there. */
export function isTypingTarget(target: { tagName?: string; isContentEditable?: boolean } | null): boolean {
  if (target === null) return false;
  if (target.isContentEditable === true) return true;
  const tag = target.tagName?.toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

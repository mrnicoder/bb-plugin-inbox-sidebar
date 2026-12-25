import { useState } from "react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** The item being dragged; dataTransfer is unreadable during dragover. */
let dragging: { kind: string; group: string; id: string } | null = null;

/**
 * Native drag-and-drop reordering inside one group. Drops from another kind
 * or group are ignored and bubble to an outer Reorderable.
 */
export function Reorderable({
  kind,
  group,
  id,
  ids,
  onMove,
  children,
  disabled = false,
}: {
  kind: string;
  group: string;
  id: string;
  ids: readonly string[];
  onMove: (id: string, beforeId: string | null) => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  const [over, setOver] = useState<"before" | "after" | null>(null);
  const accepts = () => !disabled && dragging !== null && dragging.kind === kind && dragging.group === group && dragging.id !== id;
  return (
    <div
      draggable={!disabled}
      className="relative"
      onDragStart={(event) => {
        if (disabled) return;
        event.stopPropagation();
        dragging = { kind, group, id };
        event.dataTransfer.effectAllowed = "move";
      }}
      onDragEnd={() => {
        dragging = null;
        setOver(null);
      }}
      onDragOver={(event) => {
        if (!accepts()) return;
        event.preventDefault();
        event.stopPropagation();
        const box = event.currentTarget.getBoundingClientRect();
        setOver(event.clientY < box.top + box.height / 2 ? "before" : "after");
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null);
      }}
      onDrop={(event) => {
        if (!accepts() || over === null || dragging === null) return;
        event.preventDefault();
        event.stopPropagation();
        const moved = dragging.id;
        const beforeId = over === "before" ? id : (ids[ids.indexOf(id) + 1] ?? null);
        dragging = null;
        setOver(null);
        if (beforeId !== moved) onMove(moved, beforeId);
      }}
    >
      {children}
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-x-1 h-0.5 rounded bg-sidebar-ring",
          over === "before" ? "-top-px block" : over === "after" ? "-bottom-px block" : "hidden",
        )}
      />
    </div>
  );
}

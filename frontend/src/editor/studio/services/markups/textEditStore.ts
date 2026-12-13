import { useSyncExternalStore } from "react";

/**
 * Which text box is being typed in. The annotation plugin's own editing state only ends on a click
 * on the bare page, so the viewer keeps its own and ends it on any click outside the box.
 */
let editingId: string | null = null;
const listeners = new Set<() => void>();

function set(next: string | null): void {
  if (editingId === next) return;
  editingId = next;
  for (const listener of listeners) listener();
}

export const startTextEdit = (id: string) => set(id);

export function endTextEdit(id: string): void {
  if (editingId === id) set(null);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useIsTextEditing = (id: string) => useSyncExternalStore(subscribe, () => editingId === id);

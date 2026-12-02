import { useSyncExternalStore } from "react";

let open = false;
const listeners = new Set<() => void>();

/** Whether a Markups List pop-out window is open, so the main window only builds its feed while one is. */
export function setPopoutOpen(next: boolean): void {
  if (open === next) return;
  open = next;
  for (const listener of [...listeners]) listener();
}

export function usePopoutOpen(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => open,
    () => open,
  );
}

import { useSyncExternalStore } from "react";
import type { SaveFailureContext } from "@editor/services/saveFeedback";

/** The failed save the error dialog is showing. */
export interface SaveErrorState {
  error: unknown;
  context: SaveFailureContext;
}

let current: SaveErrorState | null = null;
const listeners = new Set<() => void>();

function set(next: SaveErrorState | null): void {
  current = next;
  for (const listener of [...listeners]) listener();
}

/** Opens the dialog. A failure while one is open replaces it: the newest is the one to act on. */
export function showSaveError(state: SaveErrorState): void {
  set(state);
}

export function dismissSaveError(): void {
  if (current) set(null);
}

export function getSaveError(): SaveErrorState | null {
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSaveError(): SaveErrorState | null {
  return useSyncExternalStore(subscribe, getSaveError);
}

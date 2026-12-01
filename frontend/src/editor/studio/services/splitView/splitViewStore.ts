import { useSyncExternalStore } from "react";

export interface SplitViewState {
  open: boolean;
  /** The workbench file shown in the second pane; null picks the first open file that is not the viewer's. */
  fileId: string | null;
  /** Scrolling either pane moves the other to the same page and position. */
  sync: boolean;
}

let state: SplitViewState = { open: false, fileId: null, sync: true };
const listeners = new Set<() => void>();

function update(patch: Partial<SplitViewState>): void {
  state = { ...state, ...patch };
  for (const listener of [...listeners]) listener();
}

export function getSplitViewState(): SplitViewState {
  return state;
}

export function useSplitView(): SplitViewState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSplitViewState,
    getSplitViewState,
  );
}

export const openSplitView = () => update({ open: true });
export const closeSplitView = () => update({ open: false });
export const toggleSplitView = () => update({ open: !state.open });
export const setSplitFile = (fileId: string | null) => update({ fileId });
export const setSplitSync = (sync: boolean) => update({ sync });

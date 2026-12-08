import { useSyncExternalStore } from "react";

export type SplitPane = "main" | "split";

export interface SplitViewState {
  open: boolean;
  /** The workbench file shown in the second pane; null picks the first open file that is not the viewer's. */
  fileId: string | null;
  /** Scrolling either pane moves the other to the same page and position. */
  sync: boolean;
  /** The second pane draws what differs from the viewer's document instead of its own pages. */
  diff: boolean;
  /** The pane the reader last pointed at: the bar's controls act on it while the panes are not linked. */
  activePane: SplitPane;
  /** The second pane's zoom as a multiple of fitting its width. */
  zoom: number;
  /** Rotation the second pane adds to its pages, in degrees. */
  rotation: number;
  /** What the second pane is showing, for the bar's readouts. `percent` is the drawn width over the page's own. */
  page: number;
  pageCount: number;
  percent: number;
}

export const MIN_SPLIT_ZOOM = 0.25;
export const MAX_SPLIT_ZOOM = 8;
const ZOOM_STEP = 1.2;

const PANE_DEFAULTS = { zoom: 1, rotation: 0, diff: false, page: 1, pageCount: 0, percent: 100 };

let state: SplitViewState = { open: false, fileId: null, sync: true, activePane: "main", ...PANE_DEFAULTS };
const listeners = new Set<() => void>();

function update(patch: Partial<SplitViewState>): void {
  state = { ...state, ...patch };
  for (const listener of [...listeners]) listener();
}

const clampZoom = (zoom: number) => Math.min(Math.max(zoom, MIN_SPLIT_ZOOM), MAX_SPLIT_ZOOM);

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
export const closeSplitView = () => update({ open: false, activePane: "main", ...PANE_DEFAULTS });
export const toggleSplitView = () => (state.open ? closeSplitView() : openSplitView());
export const setSplitFile = (fileId: string | null) => update({ fileId, page: 1, pageCount: 0 });
/** The shown file's new version: same document, so the pane keeps its place. */
export const followSplitFile = (fileId: string) => update({ fileId });
export const setSplitSync = (sync: boolean) => update({ sync });
export const setSplitDiff = (diff: boolean) => update({ diff });
export const setSplitActivePane = (activePane: SplitPane) => {
  if (activePane !== state.activePane) update({ activePane });
};

export const zoomSplitIn = () => update({ zoom: clampZoom(state.zoom * ZOOM_STEP) });
export const zoomSplitOut = () => update({ zoom: clampZoom(state.zoom / ZOOM_STEP) });
export const resetSplitZoom = () => update({ zoom: 1 });
/** Scales the zoom by `factor`, as a wheel step does. */
export const zoomSplitBy = (factor: number) => update({ zoom: clampZoom(state.zoom * factor) });
/** Sets the zoom as a multiple of fitting the pane's width. */
export const setSplitZoom = (zoom: number) => update({ zoom: clampZoom(zoom) });

const PANE_ZOOM_ECHO_MS = 500;
let paneZoomedAt = -Infinity;
/** The second pane drove the zoom just now, so the viewer's zoom and scroll events that follow are its echo. */
export const markSplitPaneZoomed = () => {
  paneZoomedAt = performance.now();
};
export const isSplitPaneZoomEcho = () => performance.now() - paneZoomedAt < PANE_ZOOM_ECHO_MS;
/** Zoom so the pages are drawn at `percent` of their own width. */
export const setSplitPercent = (percent: number) => {
  if (state.percent > 0) update({ zoom: clampZoom((state.zoom * percent) / state.percent) });
};
export const rotateSplit = (degrees: number) => update({ rotation: (((state.rotation + degrees) % 360) + 360) % 360 });

/** Published by the second pane as it scrolls and resizes; a no-op when nothing changed. */
export function setSplitReadout(readout: Pick<SplitViewState, "page" | "pageCount" | "percent">): void {
  if (readout.page === state.page && readout.pageCount === state.pageCount && readout.percent === state.percent) return;
  update(readout);
}

import { useSyncExternalStore } from "react";
import { closeSplitView, getSplitViewState } from "@editor/services/splitView/splitViewStore";

/** `perFile` tints each document's ink its own colour; `changes` colours only what was added or removed. */
export type OverlayMode = "perFile" | "changes";

export interface OverlayState {
  open: boolean;
  /** The workbench file laid over the viewer's; null picks the first open PDF that is not the viewer's. */
  fileId: string | null;
  mode: OverlayMode;
  /**
   * False: the second document is the old one (the base) and the viewer's is the new one.
   * True: the other way round. Decides both the colours and which side counts as removed.
   */
  swapped: boolean;
  /** `#rrggbb` ink colours of the old and the new document in `perFile` mode. */
  oldColour: string;
  newColour: string;
  /** Page of the second document minus the viewer's page: paging the viewer keeps the pair this far apart. */
  pageShift: number;
  /** Nudge of the second document's layer, in mm at the viewer page's own size; +x right, +y down. */
  offsetXmm: number;
  offsetYmm: number;
  /** 0 shows only the old document, 1 only the new one, 0.5 both at full strength. */
  balance: number;
  /** The pane's zoom as a multiple of fitting its width. */
  zoom: number;
  /** Published by the pane for the bar: the drawn width over the page's own, and the second document's page count. */
  percent: number;
  otherPageCount: number;
}

export const MIN_OVERLAY_ZOOM = 0.25;
export const MAX_OVERLAY_ZOOM = 8;
const ZOOM_STEP = 1.2;

export const OVERLAY_COLOURS = ["#e03131", "#1c7ed6", "#2f9e44", "#ae3ec9", "#f08c00", "#0c8599"] as const;

const VIEW_DEFAULTS = {
  pageShift: 0,
  offsetXmm: 0,
  offsetYmm: 0,
  zoom: 1,
  percent: 100,
  otherPageCount: 0,
};

const INITIAL: OverlayState = {
  open: false,
  fileId: null,
  mode: "perFile",
  swapped: false,
  oldColour: OVERLAY_COLOURS[0],
  newColour: OVERLAY_COLOURS[1],
  balance: 0.5,
  ...VIEW_DEFAULTS,
};

let state: OverlayState = INITIAL;
const listeners = new Set<() => void>();

function update(patch: Partial<OverlayState>): void {
  state = { ...state, ...patch };
  for (const listener of [...listeners]) listener();
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const clampZoom = (zoom: number) => clamp(zoom, MIN_OVERLAY_ZOOM, MAX_OVERLAY_ZOOM);
/** Keeps nudges on a 0.1 mm grid, so repeated steps do not drift by float error. */
const roundMm = (mm: number) => Math.round(mm * 10) / 10;

export function getOverlayState(): OverlayState {
  return state;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useOverlay(): OverlayState {
  return useSyncExternalStore(subscribe, getOverlayState, getOverlayState);
}

const getOverlayOpen = () => state.open;

/** Whether the overlay is open, re-rendering only when that changes rather than on every readout. */
export function useOverlayOpen(): boolean {
  return useSyncExternalStore(subscribe, getOverlayOpen, getOverlayOpen);
}

/** Opens the overlay and closes the split view: both take the space beside the viewer. */
export function openOverlay(): void {
  if (getSplitViewState().open) closeSplitView();
  update({ open: true });
}
/** Keeps the chosen file, mode and colours for the next time it opens; resets paging, nudge and zoom. */
export const closeOverlay = () => {
  if (state.open) update({ open: false, ...VIEW_DEFAULTS });
};
export const toggleOverlay = () => (state.open ? closeOverlay() : openOverlay());

export const setOverlayFile = (fileId: string | null) => update({ fileId, pageShift: 0 });
export const setOverlayMode = (mode: OverlayMode) => update({ mode });
export const swapOverlayRoles = () => update({ swapped: !state.swapped });
export const setOverlayColours = (colours: Partial<Pick<OverlayState, "oldColour" | "newColour">>) => update(colours);
export const setOverlayBalance = (balance: number) => update({ balance: clamp(balance, 0, 1) });

/** Pairs the viewer's page `viewerPage` with page `otherPage` of the second document. */
export const setOverlayOtherPage = (viewerPage: number, otherPage: number) =>
  update({ pageShift: Math.round(otherPage) - Math.round(viewerPage) });

export const nudgeOverlay = (dxMm: number, dyMm: number) =>
  update({ offsetXmm: roundMm(state.offsetXmm + dxMm), offsetYmm: roundMm(state.offsetYmm + dyMm) });
export const resetOverlayNudge = () => update({ offsetXmm: 0, offsetYmm: 0 });

export const zoomOverlayIn = () => update({ zoom: clampZoom(state.zoom * ZOOM_STEP) });
export const zoomOverlayOut = () => update({ zoom: clampZoom(state.zoom / ZOOM_STEP) });
export const resetOverlayZoom = () => update({ zoom: 1 });
/** Zoom so the page is drawn at `percent` of its own width. */
export const setOverlayPercent = (percent: number) => {
  if (state.percent > 0 && percent > 0) update({ zoom: clampZoom((state.zoom * percent) / state.percent) });
};
/** A no-op when nothing changed, so the pane can publish on every layout. */
export function setOverlayReadout(readout: Pick<OverlayState, "percent" | "otherPageCount">): void {
  if (readout.percent !== state.percent || readout.otherPageCount !== state.otherPageCount) update(readout);
}

/** Restores the initial state; for tests. */
export function resetOverlayStore(): void {
  state = INITIAL;
  for (const listener of [...listeners]) listener();
}

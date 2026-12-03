import { useSyncExternalStore } from "react";
import { closeSplitView, getSplitViewState } from "@editor/services/splitView/splitViewStore";

/** `perFile` tints each document's ink its own colour; `changes` colours only what was added or removed. */
export type OverlayMode = "perFile" | "changes";

/** File 1 is the base (the old document), file 2 is laid over it (the new one). */
export type OverlaySide = "a" | "b";

export interface OverlayState {
  open: boolean;
  /** Workbench file ids; null picks the viewer's file for 1 and the first other open PDF for 2. */
  fileA: string | null;
  fileB: string | null;
  mode: OverlayMode;
  /** `#rrggbb` ink colours of file 1 and file 2 in `perFile` mode. */
  oldColour: string;
  newColour: string;
  /** Linked: paging either file pages both, always page n against page n. */
  linked: boolean;
  /** 1-based page of each file. Equal while linked. */
  pageA: number;
  pageB: number;
  /** Extra rotation per file id, in degrees. Kept for the session, across closing the overlay. */
  rotations: Record<string, number>;
  /** Nudge of file 2's layer, in mm at file 1's page size; +x right, +y down. */
  offsetXmm: number;
  offsetYmm: number;
  /** 0 shows only file 1, 1 only file 2, 0.5 both at full strength. */
  balance: number;
  /** The view's zoom as a multiple of fitting its width. */
  zoom: number;
  /** Published by the pane for the bar: the drawn width over the page's own, and each file's page count. */
  percent: number;
  pageCountA: number;
  pageCountB: number;
}

export const MIN_OVERLAY_ZOOM = 0.25;
export const MAX_OVERLAY_ZOOM = 8;
const ZOOM_STEP = 1.2;

export const OVERLAY_COLOURS = ["#e03131", "#1c7ed6", "#2f9e44", "#ae3ec9", "#f08c00", "#0c8599"] as const;

const VIEW_DEFAULTS = {
  pageA: 1,
  pageB: 1,
  offsetXmm: 0,
  offsetYmm: 0,
  zoom: 1,
  percent: 100,
  pageCountA: 0,
  pageCountB: 0,
};

const INITIAL: OverlayState = {
  open: false,
  fileA: null,
  fileB: null,
  mode: "perFile",
  oldColour: OVERLAY_COLOURS[0],
  newColour: OVERLAY_COLOURS[1],
  linked: true,
  rotations: {},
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
const toPage = (page: number) => Math.max(1, Math.round(page));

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
/** Keeps the files, mode, colours, link and rotations for the next time it opens; resets paging, nudge and zoom. */
export const closeOverlay = () => {
  if (state.open) update({ open: false, ...VIEW_DEFAULTS });
};
export const toggleOverlay = () => (state.open ? closeOverlay() : openOverlay());

/** Picks the file for one side; its pages restart at 1 (both sides while linked, so they stay paired). */
export const setOverlayFile = (side: OverlaySide, fileId: string | null) =>
  update(
    side === "a"
      ? { fileA: fileId, pageA: 1, ...(state.linked && { pageB: 1 }) }
      : { fileB: fileId, pageB: 1, ...(state.linked && { pageA: 1 }) },
  );
/** Swaps the two files, given as resolved ids because an unset side stands for a default. */
export const swapOverlayFiles = (idA: string | null, idB: string | null) =>
  update({ fileA: idB, fileB: idA, pageA: state.pageB, pageB: state.pageA });
export const setOverlayMode = (mode: OverlayMode) => update({ mode });
export const setOverlayColours = (colours: Partial<Pick<OverlayState, "oldColour" | "newColour">>) => update(colours);
export const setOverlayBalance = (balance: number) => update({ balance: clamp(balance, 0, 1) });

/** Pages one side; while linked the other follows to the same page number. */
export const setOverlayPage = (side: OverlaySide, page: number) => {
  const next = toPage(page);
  update(state.linked ? { pageA: next, pageB: next } : side === "a" ? { pageA: next } : { pageB: next });
};
/** Linking pairs page n with page n, taking file 1's page as the one to keep. */
export const setOverlayLinked = (linked: boolean) => update(linked ? { linked, pageB: state.pageA } : { linked });

/** Turns one file by `degrees`; the turn is remembered under the file's id. */
export const rotateOverlayFile = (fileId: string, degrees: number) =>
  update({
    rotations: { ...state.rotations, [fileId]: ((((state.rotations[fileId] ?? 0) + degrees) % 360) + 360) % 360 },
  });

export const nudgeOverlay = (dxMm: number, dyMm: number) =>
  update({ offsetXmm: roundMm(state.offsetXmm + dxMm), offsetYmm: roundMm(state.offsetYmm + dyMm) });
export const resetOverlayNudge = () => update({ offsetXmm: 0, offsetYmm: 0 });

export const zoomOverlayIn = () => update({ zoom: clampZoom(state.zoom * ZOOM_STEP) });
export const zoomOverlayOut = () => update({ zoom: clampZoom(state.zoom / ZOOM_STEP) });
export const resetOverlayZoom = () => update({ zoom: 1 });
/** Scales the zoom by `factor`, as a wheel step does. */
export const zoomOverlayBy = (factor: number) => update({ zoom: clampZoom(state.zoom * factor) });
/** Zoom so the page is drawn at `percent` of its own width. */
export const setOverlayPercent = (percent: number) => {
  if (state.percent > 0 && percent > 0) update({ zoom: clampZoom((state.zoom * percent) / state.percent) });
};
/** A no-op when nothing changed, so the pane can publish on every layout. */
export function setOverlayReadout(readout: Pick<OverlayState, "percent" | "pageCountA" | "pageCountB">): void {
  if (
    readout.percent !== state.percent ||
    readout.pageCountA !== state.pageCountA ||
    readout.pageCountB !== state.pageCountB
  ) {
    update(readout);
  }
}

/** Restores the initial state; for tests. */
export function resetOverlayStore(): void {
  state = INITIAL;
  for (const listener of [...listeners]) listener();
}

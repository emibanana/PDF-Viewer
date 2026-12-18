import { useSyncExternalStore } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist/types/src/display/api";
import { pdfWorkerManager } from "@editor/services/pdfWorkerManager";
import { getMarkupsUiState } from "@editor/services/markups/markupsUiStore";
import {
  buildSnapIndex,
  findSnap,
  type Axis,
  type SnapIndex,
  type SnapKind,
  type SnapPoint,
} from "@editor/services/markups/snapGeometry";
import { segmentsFromOperatorList } from "@editor/services/markups/snapPaths";
import { orthogonalAxis, orthogonalFrom } from "@editor/services/markups/measureDraft";

/** How far from the pointer, in screen pixels, a snap point still pulls it in. */
export const SNAP_RADIUS_PX = 12;

/** The open document is released this long after the last page was read, so it does not hold a pdf.js worker. */
const IDLE_CLOSE_MS = 20_000;

/** Where the next point will land: `kind` is null when it is the pointer itself, not a snap point. */
export interface SnapMarker {
  pageIndex: number;
  point: SnapPoint;
  kind: SnapKind | null;
}

let source: Blob | null = null;
let generation = 0;
let zoom = 1;
let marker: SnapMarker | null = null;
let documentPromise: Promise<PDFDocumentProxy> | null = null;
let closeTimer: ReturnType<typeof setTimeout> | null = null;
const indexes = new Map<number, SnapIndex>();
const loading = new Set<number>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) listener();
}

function closeDocument(): void {
  if (closeTimer) clearTimeout(closeTimer);
  closeTimer = null;
  const pending = documentPromise;
  documentPromise = null;
  void pending?.then((pdf) => pdfWorkerManager.destroyDocument(pdf)).catch(() => undefined);
}

/**
 * The file whose lines markups snap to; null releases everything read from the previous one.
 * Takes the file as the viewer has it, so edits in the viewer that are not saved yet do not
 * matter: markups are not page content.
 */
export function setSnapSource(file: Blob | null): void {
  if (file === source) return;
  source = file;
  generation++;
  indexes.clear();
  loading.clear();
  closeDocument();
  setSnapMarker(null);
}

/** Tells the store the page zoom, so the pull radius stays the same on screen. */
export function setSnapZoom(next: number): void {
  if (next > 0) zoom = next;
}

function openDocument(blob: Blob): Promise<PDFDocumentProxy> {
  documentPromise ??= blob.arrayBuffer().then((bytes) => pdfWorkerManager.createDocument(bytes, { openTimeoutMs: 30_000 }));
  if (closeTimer) clearTimeout(closeTimer);
  closeTimer = setTimeout(closeDocument, IDLE_CLOSE_MS);
  return documentPromise;
}

async function loadPage(pageIndex: number): Promise<void> {
  const blob = source;
  const started = generation;
  if (!blob || indexes.has(pageIndex) || loading.has(pageIndex)) return;
  loading.add(pageIndex);
  try {
    const [pdf, pdfjs] = await Promise.all([openDocument(blob), import("pdfjs-dist/legacy/build/pdf.mjs")]);
    const page = await pdf.getPage(pageIndex + 1);
    const viewport = page.getViewport({ scale: 1, rotation: 0 });
    const list = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
    const { OPS } = pdfjs;
    const segments = segmentsFromOperatorList(
      list.fnArray,
      list.argsArray,
      {
        save: OPS.save,
        restore: OPS.restore,
        transform: OPS.transform,
        constructPath: OPS.constructPath,
        endPath: OPS.endPath,
        paintFormXObjectBegin: OPS.paintFormXObjectBegin,
        paintFormXObjectEnd: OPS.paintFormXObjectEnd,
      },
      [
        viewport.transform[0],
        viewport.transform[1],
        viewport.transform[2],
        viewport.transform[3],
        viewport.transform[4],
        viewport.transform[5],
      ],
    );
    page.cleanup();
    if (started === generation) indexes.set(pageIndex, buildSnapIndex(segments));
  } catch {
    if (started === generation) indexes.set(pageIndex, buildSnapIndex([]));
  } finally {
    loading.delete(pageIndex);
  }
  if (started === generation) notify();
}

/** Starts reading a page's lines so the first snap on it is instant. */
export function warmSnapPage(pageIndex: number): void {
  if (getMarkupsUiState().snapEnabled) void loadPage(pageIndex);
}

function setSnapMarker(next: SnapMarker | null): void {
  const same =
    marker === next ||
    (marker !== null &&
      next !== null &&
      marker.pageIndex === next.pageIndex &&
      marker.kind === next.kind &&
      marker.point.x === next.point.x &&
      marker.point.y === next.point.y);
  if (same) return;
  marker = next;
  notify();
}

export function getSnapMarker(): SnapMarker | null {
  return marker;
}

export function clearSnapMarker(): void {
  setSnapMarker(null);
}

function freeMarker<T extends SnapPoint>(pageIndex: number, pos: T): T {
  setSnapMarker({ pageIndex, point: { x: pos.x, y: pos.y }, kind: null });
  return pos;
}

/**
 * The position a click or move at `pos` on the page should use: the nearest snap point when
 * snapping is on and one is in reach, else `pos` itself. The marker follows the pointer and
 * shows where the point landed. A page that is not read yet is read now and snaps from the
 * next event on.
 */
export function snapPosition<T extends SnapPoint>(pageIndex: number, pos: T, bypass = false, axis?: Axis): T {
  const ui = getMarkupsUiState();
  if (!ui.snapEnabled || bypass) return freeMarker(pageIndex, pos);
  const index = indexes.get(pageIndex);
  if (!index) {
    void loadPage(pageIndex);
    return freeMarker(pageIndex, pos);
  }
  const hit = findSnap(index, pos, SNAP_RADIUS_PX / zoom, ui.snapModes, axis);
  if (!hit) return freeMarker(pageIndex, pos);
  setSnapMarker({ pageIndex, point: hit.point, kind: hit.kind });
  return { ...pos, x: hit.point.x, y: hit.point.y };
}

/**
 * The point a pointer at `pos` stands for while drawing a line from `anchor`: Shift pulls it onto
 * the horizontal or vertical through the anchor and snaps to what lies along that line, Alt skips
 * snapping, otherwise it snaps. Every tool that lays points (measurements, calibration) goes
 * through this, so they behave alike.
 */
export function resolvePoint<T extends SnapPoint>(
  pageIndex: number,
  pos: T,
  anchor: SnapPoint | null,
  modifiers?: { shiftKey?: boolean; altKey?: boolean },
): T {
  if (modifiers?.shiftKey && anchor) {
    return snapPosition(pageIndex, orthogonalFrom(anchor, pos), modifiers.altKey, orthogonalAxis(anchor, pos));
  }
  return snapPosition(pageIndex, pos, modifiers?.altKey);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSnapMarker(): SnapMarker | null {
  return useSyncExternalStore(subscribe, () => marker);
}

export function resetSnapForTests(): void {
  source = null;
  generation = 0;
  zoom = 1;
  marker = null;
  indexes.clear();
  loading.clear();
  listeners.clear();
}

/** Puts a ready-made index in the cache; tests have no pdf.js document to read. */
export function seedSnapIndexForTests(pageIndex: number, index: SnapIndex): void {
  indexes.set(pageIndex, index);
}

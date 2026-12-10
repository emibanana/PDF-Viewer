import { useSyncExternalStore } from "react";
import { PdfAnnotationSubtype } from "@embedpdf/models";
import type { PdfAnnotationObject, Position } from "@embedpdf/models";
import { draggedIndex } from "@editor/components/viewer/orthogonalAnnotationEdit";
import { clearSnapMarker, snapPosition } from "@editor/services/markups/snapStore";

/** On the root element while a node drag snaps; MarkupsProperties.css hides the OS cursor for the snap marker. */
const SNAPPING_CLASS = "markup-node-snapping";
const END_EVENTS = ["pointerup", "pointercancel", "blur"] as const;

let editing = false;
let pointerDown = false;
const listeners = new Set<() => void>();

function setEditing(next: boolean): void {
  if (editing === next) return;
  editing = next;
  document.documentElement.classList.toggle(SNAPPING_CLASS, next);
  if (!next) clearSnapMarker();
  for (const listener of [...listeners]) listener();
}

// The plugin also edits points after the pointer is released (its commit, and follow-up
// patches), so the marker shows only while a button is held and ends after the release.
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", () => (pointerDown = true), true);
  for (const type of END_EVENTS) {
    window.addEventListener(
      type,
      () => {
        pointerDown = false;
        setTimeout(() => setEditing(false), 0);
      },
      true,
    );
  }
}

function showMarker(): void {
  if (pointerDown) setEditing(true);
}

function snapped(pageIndex: number, before: Position[], after: Position[], free: boolean): Position[] {
  const index = draggedIndex(before, after);
  if (index < 0) return after;
  const result = [...after];
  const { x, y } = snapPosition(pageIndex, after[index], free);
  if (!editing) clearSnapMarker();
  result[index] = { x, y };
  return result;
}

/**
 * The point edit `changes` makes to `annotation`, with the dragged point pulled onto the page's
 * drawing the way a measurement point is while drawing, and the snap marker shown on it until
 * the pointer is released; `free` (Shift or Alt held) leaves the point where it is. Lines,
 * polylines and polygons, measurements included, snap; other shapes pass through.
 */
export function snapVertexEdit(
  annotation: PdfAnnotationObject,
  changes: Partial<PdfAnnotationObject>,
  free: boolean,
): Partial<PdfAnnotationObject> {
  // A rotated markup stores its points unrotated, while the snap index is in page space.
  if (annotation.rotation) return changes;
  switch (annotation.type) {
    case PdfAnnotationSubtype.LINE: {
      const { linePoints } = changes as Partial<typeof annotation>;
      if (!linePoints) return changes;
      showMarker();
      const [start, end] = snapped(
        annotation.pageIndex,
        [annotation.linePoints.start, annotation.linePoints.end],
        [linePoints.start, linePoints.end],
        free,
      );
      return { ...changes, linePoints: { start, end } };
    }
    case PdfAnnotationSubtype.POLYLINE:
    case PdfAnnotationSubtype.POLYGON: {
      const { vertices } = changes as Partial<typeof annotation>;
      if (!vertices) return changes;
      showMarker();
      return { ...changes, vertices: snapped(annotation.pageIndex, annotation.vertices, vertices, free) };
    }
    default:
      return changes;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True while a node drag is snapping, so the snap marker layer shows. */
export function useNodeEditSnapping(): boolean {
  return useSyncExternalStore(subscribe, () => editing);
}

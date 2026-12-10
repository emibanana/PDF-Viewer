import type { PdfAnnotationObject } from "@embedpdf/models";

/**
 * The point edit `changes` makes to `annotation`, with the dragged point pulled onto the page's
 * drawing; `free` leaves it where the pointer put it. Core has no snapping; the studio layer
 * supplies this module with the same path.
 */
export function snapVertexEdit(
  _annotation: PdfAnnotationObject,
  changes: Partial<PdfAnnotationObject>,
  _free: boolean,
): Partial<PdfAnnotationObject> {
  return changes;
}

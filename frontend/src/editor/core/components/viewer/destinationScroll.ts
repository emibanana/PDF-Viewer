import { PdfZoomMode } from "@embedpdf/models";
import type { PdfDestinationObject } from "@embedpdf/models";

/** Room kept above the target, in points, so a heading does not sit flush against the edge. */
const HEADROOM = 16;

/**
 * Where a destination points on its page, in points down from the page top, or undefined when it
 * names no position (the top of the page is then the right place). PDF destinations count up from
 * the page bottom; XYZ gives the top-left corner and FitH/FitBH give the top edge.
 */
export function destinationTop(
  destination: PdfDestinationObject,
  pageHeight: number,
): number | undefined {
  const { zoom, view } = destination;
  const fromBottom =
    zoom.mode === PdfZoomMode.XYZ
      ? zoom.params.y
      : zoom.mode === PdfZoomMode.FitHorizontal ||
          zoom.mode === PdfZoomMode.FitBoundingBoxHorizontal
        ? view[0]
        : undefined;
  // 0 is how the engine reports "no value", and a position past the page is not on it.
  if (!fromBottom || !Number.isFinite(fromBottom) || fromBottom > pageHeight) {
    return undefined;
  }
  return Math.max(0, pageHeight - fromBottom - HEADROOM);
}

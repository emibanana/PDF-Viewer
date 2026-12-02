import { clampCrop, type ImageCrop } from "@editor/services/markups/imageMarkup";
import { clientToPagePixels, type QuarterTurns } from "@editor/services/markups/pageGeometry";

export type CropHandle = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

export const CROP_HANDLES: readonly CropHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

interface Point {
  x: number;
  y: number;
}

/**
 * A pointer movement on screen as a movement in the page's own unrotated space, in PDF points:
 * undoes the page's rotation and the zoom.
 */
export function clientDeltaToPagePoints(delta: Point, turns: QuarterTurns, zoom: number): Point {
  const pixels = clientToPagePixels(delta, { left: 0, top: 0, width: 0, height: 0 }, { width: 0, height: 0 }, turns);
  return { x: pixels.x / zoom, y: pixels.y / zoom };
}

/**
 * The crop after dragging `handle` by `delta` (page points, unrotated space) from `start`, for a
 * whole picture of `fullSize`. Handles name the edges as the unrotated page has them. The dragged
 * side stops where it would leave less than a tenth of the picture; the opposite side never moves.
 */
export function dragCrop(start: ImageCrop, handle: CropHandle, delta: Point, fullSize: { width: number; height: number }): ImageCrop {
  if (fullSize.width <= 0 || fullSize.height <= 0) return start;
  const dx = delta.x / fullSize.width;
  const dy = delta.y / fullSize.height;
  const moved = { ...start };
  if (handle.includes("w")) moved.left += dx;
  if (handle.includes("e")) moved.right -= dx;
  if (handle.includes("n")) moved.top += dy;
  if (handle.includes("s")) moved.bottom -= dy;
  // clampCrop keeps the side it is told changed and shrinks the other, so name the side that did not move; one axis per call so a corner resolves each independently.
  const horizontal = clampCrop({ ...moved, top: start.top, bottom: start.bottom }, handle.includes("w") ? "right" : "left");
  const vertical = clampCrop({ ...moved, left: start.left, right: start.right }, handle.includes("n") ? "bottom" : "top");
  return { left: horizontal.left, right: horizontal.right, top: vertical.top, bottom: vertical.bottom };
}

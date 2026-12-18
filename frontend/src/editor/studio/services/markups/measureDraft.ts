import { useSyncExternalStore } from "react";
import type { MeasureScale } from "@editor/utils/measurementTypes";
import { measureSpecForKind, type MarkupKind, type MarkupPoint } from "@editor/services/markups/markupModel";
import {
  DEFAULT_PRECISION,
  computeMeasurement,
  defaultExtent,
  effectiveScale,
  formatPrimary,
  isSampledKind,
  sampleControlPoints,
} from "@editor/services/markups/measureMath";
import { labelAnchor } from "@editor/services/markups/labelPlacement";
import { formatPaperDistance } from "@editor/utils/measurementUtils";

/**
 * The measurement being drawn, before it is a markup: the points laid so far and where the
 * pointer is. The plugin's own preview is switched off for measurement tools; the page overlay
 * draws this instead, as a thin indicator line with the live value, and the markup replaces it
 * on completion.
 */
export interface MeasureDraft {
  pageIndex: number;
  /** "calibrate" is the two-point span that sets a page's scale: drawn like a measurement, in its own colour. */
  kind: MarkupKind | "calibrate";
  /** Points already placed, in page points. */
  placed: MarkupPoint[];
  /** The live end that follows the pointer; null for a drag-drawn rectangle. */
  cursor: MarkupPoint | null;
  /** True while a drag draws an area as a rectangle: `placed` holds its four corners. */
  rectangle: boolean;
  /** The point Shift keeps the next point orthogonal to; null when there is none. */
  anchor: MarkupPoint | null;
}

export interface DraftShape {
  /** Drawn solid. */
  path: MarkupPoint[];
  /** Drawn dotted: the side an unenclosed area still lacks. */
  closing: [MarkupPoint, MarkupPoint] | null;
  text: string | null;
  textAt: MarkupPoint | null;
}

const isClosed = (kind: MarkupKind) => kind === "area" || kind === "volume";

/** Same as the saved markup's value: a wall or slab with no height or depth set yet uses the unit's default, as on commit. */
function valueText(
  kind: MarkupKind,
  points: readonly MarkupPoint[],
  scale: MeasureScale | null,
  precision: number,
): string | null {
  const { unit } = effectiveScale(scale);
  const { height, depth } = defaultExtent(unit);
  const subtype = measureSpecForKind(kind).subtype;
  const geometry =
    kind === "length" || kind === "line"
      ? { linePoints: { start: points[0], end: points[points.length - 1] } }
      : { vertices: [...points] };
  const measurement = computeMeasurement(
    { type: subtype, custom: { markup: { v: 1, kind, height, depth } }, ...geometry },
    scale,
  );
  return measurement ? formatPrimary(measurement, precision) : null;
}

/** What the overlay draws for `draft`; null while there is nothing to draw yet. */
export function draftShape(draft: MeasureDraft, scale: MeasureScale | null, precision = DEFAULT_PRECISION): DraftShape | null {
  const { kind, placed, cursor, rectangle } = draft;
  if (kind === "calibrate") {
    const [from, to] = cursor ? [placed[0], cursor] : placed;
    if (!from || !to) return null;
    const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    return {
      path: [from, to],
      closing: null,
      text: formatPaperDistance(Math.hypot(to.x - from.x, to.y - from.y)),
      textAt: middle,
    };
  }
  if (rectangle) {
    if (placed.length < 4) return null;
    const text = valueText(kind, placed, scale, precision);
    return {
      path: [...placed, placed[0]],
      closing: null,
      text,
      textAt: labelAnchor({ type: measureSpecForKind(kind).subtype, vertices: placed }, kind),
    };
  }
  const points = cursor ? [...placed, cursor] : [...placed];
  if (points.length < 2) return null;
  if (isSampledKind(kind)) {
    const sampled = sampleControlPoints(kind, points).points;
    const text = valueText("polylength", sampled, scale, precision);
    return {
      path: sampled,
      closing: null,
      text,
      textAt: labelAnchor({ type: measureSpecForKind(kind).subtype, vertices: sampled }, "polylength"),
    };
  }
  if (isClosed(kind)) {
    const enclosed = points.length >= 3;
    const text = enclosed ? valueText(kind, points, scale, precision) : valueText("polylength", points, scale, precision);
    const textAt = labelAnchor({ type: measureSpecForKind(kind).subtype, vertices: points }, enclosed ? kind : "polylength");
    return { path: points, closing: enclosed ? [points[points.length - 1], points[0]] : null, text, textAt };
  }
  if (kind === "angle") {
    const text =
      points.length >= 3 ? valueText("angle", points, scale, precision) : valueText("polylength", points, scale, precision);
    return {
      path: points,
      closing: null,
      text,
      textAt:
        points.length >= 3
          ? points[1]
          : labelAnchor({ type: measureSpecForKind(kind).subtype, vertices: points }, "polylength"),
    };
  }
  const text = valueText(kind === "line" || kind === "length" ? kind : "polylength", points, scale, precision);
  return {
    path: points,
    closing: null,
    text,
    textAt: labelAnchor({ type: measureSpecForKind(kind).subtype, vertices: points }, "polylength"),
  };
}

/**
 * Pulls `pos` onto the horizontal or vertical through `anchor`, whichever the pointer is nearer
 * to: what Shift does while drawing.
 */
export function orthogonalFrom<T extends MarkupPoint>(anchor: MarkupPoint, pos: T): T {
  return orthogonalAxis(anchor, pos) === "horizontal" ? { ...pos, y: anchor.y } : { ...pos, x: anchor.x };
}

/** The axis through `anchor` that Shift locks to: the one the pointer is nearer to. */
export function orthogonalAxis(anchor: MarkupPoint, pos: MarkupPoint): "horizontal" | "vertical" {
  return Math.abs(pos.x - anchor.x) >= Math.abs(pos.y - anchor.y) ? "horizontal" : "vertical";
}

/** Corners of the rectangle between two opposite corners, in drawing order; `square` makes the sides equal. */
export function rectangleCorners(from: MarkupPoint, to: MarkupPoint, square = false): MarkupPoint[] {
  let dx = to.x - from.x;
  let dy = to.y - from.y;
  if (square) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * side;
    dy = Math.sign(dy || 1) * side;
  }
  return [
    { x: from.x, y: from.y },
    { x: from.x + dx, y: from.y },
    { x: from.x + dx, y: from.y + dy },
    { x: from.x, y: from.y + dy },
  ];
}

let draft: MeasureDraft | null = null;
const listeners = new Set<() => void>();
const cancellers = new Map<string, () => void>();

function notify(): void {
  for (const listener of [...listeners]) listener();
}

export function getMeasureDraft(): MeasureDraft | null {
  return draft;
}

export function setMeasureDraft(next: MeasureDraft): void {
  draft = next;
  notify();
}

/** Removes the drawn indicator; `pageIndex` limits it to a draft on that page so another page's handler cannot wipe it. */
export function clearMeasureDraft(pageIndex?: number): void {
  if (!draft || (pageIndex !== undefined && draft.pageIndex !== pageIndex)) return;
  draft = null;
  notify();
}

/**
 * Drops a measurement draft of `pageIndex` whose handler is gone. The plugin replaces a page's
 * handlers when the page scrolls out of and back into view, or on zoom, without telling the old
 * ones, so the points they held are lost while the indicator would stay frozen on the page and
 * Esc would spend its first press clearing it. A calibration draft is the overlay's own and stays.
 */
export function clearOrphanedMeasureDraft(pageIndex: number): void {
  if (draft?.kind !== "calibrate") clearMeasureDraft(pageIndex);
}

/**
 * Lets Esc reach a page's handler: each drafting handler registers how it forgets the points it
 * holds. Keyed by page and tool so a handler the plugin recreates (on zoom) replaces its
 * predecessor instead of piling up.
 */
export function registerDraftCanceller(key: string, cancel: () => void): void {
  cancellers.set(key, cancel);
}

/** Abandons the measurement being drawn. Returns whether there was one, so Esc can fall through to disarming the tool. */
export function cancelMeasureDraft(): boolean {
  const had = draft !== null;
  for (const cancel of [...cancellers.values()]) cancel();
  clearMeasureDraft();
  return had;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useMeasureDraft(): MeasureDraft | null {
  return useSyncExternalStore(subscribe, getMeasureDraft);
}

export function resetMeasureDraftForTests(): void {
  draft = null;
  listeners.clear();
  cancellers.clear();
}

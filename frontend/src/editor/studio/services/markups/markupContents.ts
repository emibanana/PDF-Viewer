import { DEFAULT_PRECISION, computeMeasurement, defaultExtent, formatPrimary } from "@editor/services/markups/measureMath";
import {
  dimensionLayout,
  dimensionStyleOf,
  rectOfBounds,
  type DimensionSource,
  type PageRect,
} from "@editor/services/markups/dimensionLayout";
import { markupKindOf, mergeMarkupCustom, readMarkupCustom } from "@editor/services/markups/markupModel";
import type { PageScale } from "@editor/services/markups/pageScaleStore";

export interface MarkupPatch {
  contents?: string;
  custom?: Record<string, unknown>;
  rect?: PageRect;
}

export interface MarkupPatchOptions {
  /**
   * Also rewrite `/Contents` of a measurement another program wrote (a `*Dimension` annotation
   * without our fields). Off by default: that comment is the author's, and only a geometry edit
   * made here makes it stale.
   */
  rewriteForeignContents?: boolean;
  /** The page's `/Rotate` in quarter turns, which decides how a Length's caption is turned. */
  turns?: number;
}

/** A rect that moved less than this, in page points, is the one it was. */
const RECT_EPSILON = 0.01;

const sameRect = (a: PageRect | undefined, b: PageRect) =>
  !!a &&
  Math.abs(a.origin.x - b.origin.x) < RECT_EPSILON &&
  Math.abs(a.origin.y - b.origin.y) < RECT_EPSILON &&
  Math.abs(a.size.width - b.size.width) < RECT_EPSILON &&
  Math.abs(a.size.height - b.size.height) < RECT_EPSILON;

/** The box that holds a Length with its leaders, arrowheads and caption: the annotation's rect is what selects and clips it. */
function dimensionRect(annotation: DimensionSource, pageScale: PageScale | null, turns: number | undefined): PageRect | null {
  const layout = dimensionLayout(annotation, pageScale, undefined, turns);
  return layout && rectOfBounds(layout.geometry.bounds);
}

/**
 * What an own measurement markup still needs so that `/Contents` shows its current value on
 * `pageScale` and its wall height or slab depth is set: the fields to write, or null when it is
 * already right. Ones whose comment the user wrote (`manualContents`) are never touched, and
 * annotations that are not ours only get their `/Contents` rewritten on request. Extents are only
 * defaulted once the page has a scale, because a default in paper units would be wrong the
 * moment a scale is set.
 *
 * A Length also keeps its value in `custom.markup.measured` (the saved appearance cannot measure)
 * and its `rect` fitted around everything it draws, so selecting it, dragging it and clipping it
 * follow the drawing and not just the two measured points.
 */
export function computeMarkupPatch(
  annotation: DimensionSource,
  pageScale: PageScale | null,
  options: MarkupPatchOptions = {},
): MarkupPatch | null {
  const markup = readMarkupCustom(annotation.custom);
  if (!markup) return options.rewriteForeignContents ? foreignPatch(annotation, pageScale, options.turns) : null;
  const scale = pageScale?.scale ?? null;
  const patch: MarkupPatch = {};
  let custom = annotation.custom;
  if (scale) {
    const extent = defaultExtent(scale.unit);
    if (markup.kind === "wall" && markup.height === undefined) {
      custom = mergeMarkupCustom(custom, { height: extent.height });
    } else if (markup.kind === "volume" && markup.depth === undefined) {
      custom = mergeMarkupCustom(custom, { depth: extent.depth });
    }
  }
  const measurement = computeMeasurement({ ...annotation, custom }, scale);
  const text = measurement ? formatPrimary(measurement, pageScale?.precision ?? DEFAULT_PRECISION) : null;
  if (markup.kind === "length" && text !== null && text !== markup.measured) {
    custom = mergeMarkupCustom(custom, { measured: text });
  }
  if (custom !== annotation.custom) patch.custom = custom as Record<string, unknown>;
  if (!markup.manualContents && text !== null && text !== annotation.contents) patch.contents = text;
  if (markup.kind === "length") {
    const rect = dimensionRect({ ...annotation, custom }, pageScale, options.turns);
    if (rect && !sameRect(annotation.rect, rect)) patch.rect = rect;
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

/**
 * A measurement from another program whose geometry was edited here: its `/Contents` is ours
 * from then on, and a Length also becomes one of ours (with the style it was read with), so the
 * save writes it a fresh appearance instead of keeping the one drawn for its old geometry.
 */
function foreignPatch(annotation: DimensionSource, pageScale: PageScale | null, turns: number | undefined): MarkupPatch | null {
  const kind = markupKindOf(annotation);
  if (!kind) return null;
  const measurement = computeMeasurement(annotation, pageScale?.scale ?? null);
  const text = measurement ? formatPrimary(measurement, pageScale?.precision ?? DEFAULT_PRECISION) : null;
  const patch: MarkupPatch = {};
  if (text !== null && text !== annotation.contents) patch.contents = text;
  if (kind === "length" && annotation.linePoints) {
    const { leader, extension, caption } = dimensionStyleOf(annotation);
    const custom = mergeMarkupCustom(annotation.custom, {
      kind,
      leader,
      extension,
      caption,
      ...(text !== null ? { measured: text } : {}),
    });
    patch.custom = custom;
    const rect = dimensionRect({ ...annotation, custom }, pageScale, turns);
    if (rect && !sameRect(annotation.rect, rect)) patch.rect = rect;
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

/** `annotation` with {@link computeMarkupPatch} applied; the same object when nothing changes. */
export function normalizeMarkupAnnotation<A extends DimensionSource>(
  annotation: A,
  pageScale: PageScale | null,
  options: MarkupPatchOptions = {},
): A {
  const patch = computeMarkupPatch(annotation, pageScale, options);
  return patch ? { ...annotation, ...patch } : annotation;
}

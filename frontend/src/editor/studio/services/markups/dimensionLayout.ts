import {
  DEFAULT_DIMENSION_STYLE,
  dimensionGeometry,
  type DimensionGeometry,
  type DimensionStyle,
} from "@editor/services/markups/dimensionGeometry";
import { dimensionExtrasFor } from "@editor/services/markups/dimensionExtras";
import { readMarkupCustom, type MarkupAnnotation, type MarkupPoint } from "@editor/services/markups/markupModel";
import { DEFAULT_PRECISION, computeMeasurement, formatPrimary } from "@editor/services/markups/measureMath";
import type { PageScale } from "@editor/services/markups/pageScaleStore";

/** What a Length is drawn from: the annotation's points, its stroke width, and where its style is kept. */
export interface DimensionSource extends MarkupAnnotation {
  id?: string;
  strokeWidth?: number;
}

/**
 * How a Length is drawn. Our own fields on the annotation win; a dimension from another program
 * uses what was read from its file when it was opened; anything else gets Revu's defaults.
 */
export function dimensionStyleOf(annotation: DimensionSource): DimensionStyle {
  const own = readMarkupCustom(annotation.custom);
  const foreign = annotation.id ? dimensionExtrasFor(annotation.id) : undefined;
  return {
    ...DEFAULT_DIMENSION_STYLE,
    leader: own?.leader ?? foreign?.leader ?? DEFAULT_DIMENSION_STYLE.leader,
    extension: own?.extension ?? foreign?.extension ?? DEFAULT_DIMENSION_STYLE.extension,
    caption: own?.caption ?? foreign?.caption ?? DEFAULT_DIMENSION_STYLE.caption,
    strokeWidth: annotation.strokeWidth && annotation.strokeWidth > 0 ? annotation.strokeWidth : DEFAULT_DIMENSION_STYLE.strokeWidth,
  };
}

/** The measured value of a Length on the page's scale, as its caption shows it. Empty when there is no geometry to measure. */
export function dimensionText(annotation: DimensionSource, pageScale: PageScale | null): string {
  const measurement = computeMeasurement(annotation, pageScale?.scale ?? null);
  return (measurement && formatPrimary(measurement, pageScale?.precision ?? DEFAULT_PRECISION)) || "";
}

export interface DimensionLayout {
  geometry: DimensionGeometry;
  style: DimensionStyle;
  text: string;
}

/**
 * The drawn parts of a Length in page points, y down. `leader` overrides the stored offset, for
 * showing a drag before it is committed. `turns` is the page's `/Rotate` in quarter turns. Null
 * when the annotation has no two distinct points.
 */
export function dimensionLayout(
  annotation: DimensionSource,
  pageScale: PageScale | null,
  leader?: number,
  turns = 0,
): DimensionLayout | null {
  const points = annotation.linePoints;
  if (!points) return null;
  const style = dimensionStyleOf(annotation);
  if (leader !== undefined) style.leader = leader;
  const text = dimensionText(annotation, pageScale);
  const geometry = dimensionGeometry(points.start, points.end, style, text, true, turns);
  return geometry && { geometry, style, text };
}

export interface PageRect {
  origin: MarkupPoint;
  size: { width: number; height: number };
}

export function rectOfBounds({ left, top, right, bottom }: DimensionGeometry["bounds"]): PageRect {
  return { origin: { x: left, y: top }, size: { width: right - left, height: bottom - top } };
}

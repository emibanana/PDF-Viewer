import {
  PdfAnnotationLineEnding,
  PdfAnnotationSubtype,
  type LineEndings,
  type PdfAnnotationBorderStyle,
  type PdfAnnotationFlagName,
} from "@embedpdf/models";
import {
  readLineStyle,
  strokeStyleFields,
  type LineStyleKind,
} from "@editor/components/annotation/shared/annotationStyle";
import type { DimensionStyle } from "@editor/services/markups/dimensionGeometry";
import { dimensionStyleOf } from "@editor/services/markups/dimensionLayout";
import { fillOpacityOf } from "@editor/services/markups/fillOpacity";
import {
  DEFAULT_PRECISION,
  computeMeasurement,
  formatPrimary,
} from "@editor/services/markups/measureMath";
import {
  markupKindOf,
  mergeMarkupCustom,
  readMarkupCustom,
  type MarkupAnnotation,
} from "@editor/services/markups/markupModel";
import type { PageScale } from "@editor/services/markups/pageScaleStore";
import {
  mergeRichText,
  plainOf,
  readRichText,
  type RichParagraph,
} from "@editor/services/markups/richText";

/** What the Appearance fields show and edit; `fillColor` and `opacity` are absent where the annotation has none. */
export interface AppearanceValues {
  strokeColor?: string;
  fillColor?: string;
  opacity?: number;
  /** The fill's own alpha, for a filled rectangle, ellipse or polygon with a plain border. */
  fillOpacity?: number;
  strokeWidth?: number;
  lineStyle?: LineStyleKind;
  /** Scallop size of a rectangle, ellipse or polygon border: 0 is a plain border. Absent on measurements, whose outline stays plain. */
  cloudIntensity?: CloudIntensity;
}

export type CloudIntensity = 0 | 1 | 2;

/** The part of an annotation the Properties fields read; every field is optional because the subtypes differ. */
export interface PropertyAnnotation extends MarkupAnnotation {
  id?: string;
  author?: string;
  created?: Date;
  modified?: Date;
  flags?: PdfAnnotationFlagName[];
  strokeColor?: string;
  color?: string;
  opacity?: number;
  strokeWidth?: number;
  strokeStyle?: PdfAnnotationBorderStyle;
  strokeDashArray?: number[];
  lineEndings?: LineEndings;
  cloudyBorderIntensity?: number;
}

export const MIN_WIDTH = 0.25;

/** Below this a markup is effectively invisible and hard to find again. */
export const MIN_OPACITY = 0.1;

const FILLABLE: ReadonlySet<PdfAnnotationSubtype> = new Set([
  PdfAnnotationSubtype.POLYGON,
  PdfAnnotationSubtype.SQUARE,
  PdfAnnotationSubtype.CIRCLE,
]);

/** The subtypes whose line can be dashed, whether or not the file says how it is drawn. */
const STYLED_LINE: ReadonlySet<PdfAnnotationSubtype> = new Set([
  ...FILLABLE,
  PdfAnnotationSubtype.LINE,
  PdfAnnotationSubtype.POLYLINE,
  PdfAnnotationSubtype.INK,
]);

/** The thinnest line it can have: a shape may have none at all and show by its fill. */
export function minWidthOf(annotation: PropertyAnnotation): number {
  return FILLABLE.has(annotation.type) && !markupKindOf(annotation)
    ? 0
    : MIN_WIDTH;
}

/** Whether the annotation has an interior that the fill colour applies to. */
export function hasFill(annotation: PropertyAnnotation): boolean {
  return FILLABLE.has(annotation.type) && typeof annotation.color === "string";
}

export function readAppearance(
  annotation: PropertyAnnotation,
): AppearanceValues {
  const values: AppearanceValues = {};
  if (typeof annotation.strokeColor === "string")
    values.strokeColor = annotation.strokeColor;
  if (hasFill(annotation)) values.fillColor = annotation.color;
  if (typeof annotation.opacity === "number")
    values.opacity = annotation.opacity;
  if (
    annotation.id &&
    FILLABLE.has(annotation.type) &&
    hasFill(annotation) &&
    annotation.color !== "transparent" &&
    !annotation.cloudyBorderIntensity
  ) {
    values.fillOpacity =
      fillOpacityOf({ id: annotation.id, custom: annotation.custom }) ?? 1;
  }
  if (typeof annotation.strokeWidth === "number")
    values.strokeWidth = annotation.strokeWidth;
  if (
    annotation.strokeStyle !== undefined ||
    STYLED_LINE.has(annotation.type)
  ) {
    values.lineStyle = readLineStyle(annotation);
  }
  if (FILLABLE.has(annotation.type) && !markupKindOf(annotation)) {
    values.cloudIntensity = Math.min(
      2,
      Math.max(0, Math.round(annotation.cloudyBorderIntensity ?? 0)),
    ) as CloudIntensity;
  }
  return values;
}

/**
 * The annotation fields that apply `change` to `annotation`. A width change on a patterned line
 * re-derives its dash pattern, and fields the annotation does not have are left out. A `/Line`
 * without `/LE` also gets explicit "None" endings: any edit makes the engine regenerate its
 * appearance, and without `/LE` it would draw arrowheads the original did not have.
 */
export function appearancePatch(
  annotation: PropertyAnnotation,
  change: AppearanceValues,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if (change.strokeColor !== undefined && "strokeColor" in annotation)
    patch.strokeColor = change.strokeColor;
  if (change.fillColor !== undefined && hasFill(annotation))
    patch.color = change.fillColor;
  if (change.opacity !== undefined && "opacity" in annotation)
    patch.opacity = clamp(change.opacity, MIN_OPACITY, 1);
  if (change.fillOpacity !== undefined && FILLABLE.has(annotation.type)) {
    patch.custom = {
      ...(annotation.custom as object | undefined),
      fillOpacity: clamp(change.fillOpacity, 0, 1),
    };
  }
  const current = readAppearance(annotation);
  const widthChanged =
    change.strokeWidth !== undefined && "strokeWidth" in annotation;
  if (widthChanged)
    patch.strokeWidth = Math.max(
      minWidthOf(annotation),
      change.strokeWidth as number,
    );
  const styleChanged =
    change.lineStyle !== undefined && current.lineStyle !== undefined;
  if (
    styleChanged ||
    (widthChanged && current.lineStyle && current.lineStyle !== "solid")
  ) {
    const width =
      (patch.strokeWidth as number | undefined) ?? current.strokeWidth ?? 1;
    Object.assign(
      patch,
      strokeStyleFields(
        change.lineStyle ?? current.lineStyle ?? "solid",
        width,
      ),
    );
  }
  if (change.cloudIntensity !== undefined && FILLABLE.has(annotation.type))
    patch.cloudyBorderIntensity = change.cloudIntensity;
  if (
    Object.keys(patch).length > 0 &&
    annotation.type === PdfAnnotationSubtype.LINE &&
    !annotation.lineEndings
  ) {
    patch.lineEndings = {
      start: PdfAnnotationLineEnding.None,
      end: PdfAnnotationLineEnding.None,
    };
  }
  return patch;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function subjectPatch(subject: string): Record<string, unknown> {
  return { subject };
}

/** The label lives in our own fields; an empty label removes it. */
export function labelPatch(
  annotation: MarkupAnnotation,
  label: string,
): Record<string, unknown> | null {
  if (!readMarkupCustom(annotation.custom)) return null;
  return {
    custom: mergeMarkupCustom(annotation.custom, {
      label: label === "" ? undefined : label,
    }),
  };
}

/**
 * The comment the user typed. On our measurement markups it is marked as theirs so the measured
 * value stops overwriting it; clearing it hands `/Contents` back to the measured value.
 */
export function commentPatch(
  annotation: MarkupAnnotation,
  text: string,
  pageScale: PageScale | null,
): Record<string, unknown> {
  const rich = readRichText(annotation.custom);
  // Typing over a styled text box's text replaces its styling: the plain text would disagree with the runs.
  if (rich && text !== plainOf(rich))
    return { contents: text, custom: mergeRichText(annotation.custom, null) };
  if (!readMarkupCustom(annotation.custom)) return { contents: text };
  if (text === "") return resetCommentPatch(annotation, pageScale);
  return {
    contents: text,
    custom: mergeMarkupCustom(annotation.custom, { manualContents: true }),
  };
}

/** A text box's styled text: the runs go in `custom`, their plain text in `/Contents`. Unstyled runs store no styling at all. */
export function richTextPatch(
  annotation: MarkupAnnotation,
  paragraphs: readonly RichParagraph[],
): Record<string, unknown> {
  return {
    contents: plainOf(paragraphs),
    custom: mergeRichText(annotation.custom, paragraphs),
  };
}

/** Drops the typed comment so `/Contents` shows the measured value again. */
export function resetCommentPatch(
  annotation: MarkupAnnotation,
  pageScale: PageScale | null,
): Record<string, unknown> {
  const custom = mergeMarkupCustom(annotation.custom, {
    manualContents: undefined,
  });
  const measurement = computeMeasurement(
    { ...annotation, custom },
    pageScale?.scale ?? null,
  );
  const text = measurement
    ? formatPrimary(measurement, pageScale?.precision ?? DEFAULT_PRECISION)
    : null;
  return { custom, contents: text ?? "" };
}

/** Wall height or slab depth, in the page scale's unit. Values that are not positive numbers are refused (null). */
export function extentPatch(
  annotation: MarkupAnnotation,
  field: "height" | "depth",
  value: number,
): Record<string, unknown> | null {
  if (
    !readMarkupCustom(annotation.custom) ||
    !Number.isFinite(value) ||
    value <= 0
  )
    return null;
  const custom = mergeMarkupCustom(
    annotation.custom,
    field === "height" ? { height: value } : { depth: value },
  );
  return { custom };
}

/**
 * Offset, extension or caption of a Length, in page points. Null for anything that is not a
 * Length, a value that is not a finite number, or a negative extension. Writes the whole style
 * with the change, so a Length from another program is ours from then on with what it came with.
 */
export function dimensionPatch(
  annotation: PropertyAnnotation,
  change: Partial<Pick<DimensionStyle, "leader" | "extension" | "caption">>,
): Record<string, unknown> | null {
  if (markupKindOf(annotation) !== "length") return null;
  if (change.leader !== undefined && !Number.isFinite(change.leader))
    return null;
  if (
    change.extension !== undefined &&
    !(Number.isFinite(change.extension) && change.extension >= 0)
  )
    return null;
  const { leader, extension, caption } = dimensionStyleOf(annotation);
  return {
    custom: mergeMarkupCustom(annotation.custom, {
      kind: "length",
      leader,
      extension,
      caption,
      ...change,
    }),
  };
}

/** True when the annotation is marked hidden or not viewable, which the on-page labels follow. */
export function isHiddenAnnotation(
  annotation: Pick<PropertyAnnotation, "flags">,
): boolean {
  return !!annotation.flags?.some(
    (flag) => flag === "hidden" || flag === "noView" || flag === "invisible",
  );
}

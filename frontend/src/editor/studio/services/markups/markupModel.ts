import { PdfAnnotationSubtype } from "@embedpdf/models";

export const MARKUP_KINDS = [
  "length",
  "line",
  "polylength",
  "curve",
  "arc",
  "area",
  "wall",
  "volume",
  "angle",
  "count",
] as const;
export type MarkupKind = (typeof MARKUP_KINDS)[number];

export type MeasureToolId =
  | "measureLength"
  | "measureLine"
  | "measurePolylength"
  | "measureCurve"
  | "measureArc"
  | "measureArea"
  | "measureWall"
  | "measureVolume"
  | "measureAngle"
  | "measureCount";

export interface MeasureToolSpec {
  id: MeasureToolId;
  kind: MarkupKind;
  subtype: PdfAnnotationSubtype;
  /** `/IT` written to the file, which is how Acrobat and Revu recognise a measurement. */
  intent: "LineDimension" | "PolyLineDimension" | "PolygonDimension" | "PolyLineAngle" | "PolygonCount";
  /** `/Subj` of a new markup; the Markups List groups by it. */
  subject: string;
}

export const MEASURE_TOOL_SPECS: readonly MeasureToolSpec[] = [
  {
    id: "measureLength",
    kind: "length",
    subtype: PdfAnnotationSubtype.LINE,
    intent: "LineDimension",
    subject: "Length",
  },
  {
    id: "measureLine",
    kind: "line",
    subtype: PdfAnnotationSubtype.LINE,
    intent: "LineDimension",
    subject: "Line",
  },
  {
    id: "measurePolylength",
    kind: "polylength",
    subtype: PdfAnnotationSubtype.POLYLINE,
    intent: "PolyLineDimension",
    subject: "Polylength",
  },
  {
    id: "measureCurve",
    kind: "curve",
    subtype: PdfAnnotationSubtype.POLYLINE,
    intent: "PolyLineDimension",
    subject: "Curve",
  },
  {
    id: "measureArc",
    kind: "arc",
    subtype: PdfAnnotationSubtype.POLYLINE,
    intent: "PolyLineDimension",
    subject: "Arc",
  },
  {
    id: "measureArea",
    kind: "area",
    subtype: PdfAnnotationSubtype.POLYGON,
    intent: "PolygonDimension",
    subject: "Area",
  },
  {
    id: "measureWall",
    kind: "wall",
    subtype: PdfAnnotationSubtype.POLYLINE,
    intent: "PolyLineDimension",
    subject: "Wall",
  },
  {
    id: "measureVolume",
    kind: "volume",
    subtype: PdfAnnotationSubtype.POLYGON,
    intent: "PolygonDimension",
    subject: "Volume",
  },
  {
    id: "measureAngle",
    kind: "angle",
    subtype: PdfAnnotationSubtype.POLYLINE,
    intent: "PolyLineAngle",
    subject: "Angle",
  },
  {
    id: "measureCount",
    kind: "count",
    subtype: PdfAnnotationSubtype.POLYGON,
    intent: "PolygonCount",
    subject: "Count",
  },
];

export function measureSpecForKind(kind: MarkupKind): MeasureToolSpec {
  return MEASURE_TOOL_SPECS.find((spec) => spec.kind === kind) as MeasureToolSpec;
}

export function measureSpecForToolId(id: string): MeasureToolSpec | undefined {
  return MEASURE_TOOL_SPECS.find((spec) => spec.id === id);
}

export function isMeasureToolId(id: string | null | undefined): id is MeasureToolId {
  return !!id && MEASURE_TOOL_SPECS.some((spec) => spec.id === id);
}

/** Kinds whose geometry is a closed polygon. */
export function isClosedKind(kind: MarkupKind): boolean {
  return kind === "area" || kind === "volume";
}

export interface MarkupPoint {
  x: number;
  y: number;
}

export const CAPTION_PLACEMENTS = ["inline", "top", "none"] as const;
/** Where a Length shows its value: in a gap of the dimension line, above it, or nowhere. */
export type CaptionPlacement = (typeof CAPTION_PLACEMENTS)[number];

/**
 * Our fields on an annotation, stored under `custom.markup`. EmbedPDF writes `custom` as JSON
 * into `/EPDFCustom`, so it survives save and reopen. Heights and depths are in the page
 * scale's unit.
 */
export interface MarkupCustom {
  v: 1;
  kind: MarkupKind;
  label?: string;
  status?: string;
  height?: number;
  depth?: number;
  /** Curve and arc only: the clicked points; the annotation's vertices are the sampled spline or arc. */
  controlPoints?: MarkupPoint[];
  /** Set once the user types their own comment, so the measured value stops overwriting it. */
  manualContents?: boolean;
  /** Length only: how far the dimension line sits from the measured points; the sign picks the side (`/LL`). */
  leader?: number;
  /** Length only: how far the leader lines run past the dimension line (`/LLE`). */
  extension?: number;
  caption?: CaptionPlacement;
  /** Length only: the value as shown on the page's scale, kept for the saved appearance, which cannot measure. */
  measured?: string;
  /**
   * Area and volume only: holes taken out of the measured area, each a polygon in PDF points
   * relative to the outline's first vertex. Relative, so moving the markup carries its holes
   * along; editing the first vertex therefore also moves them.
   */
  cutouts?: MarkupPoint[][];
  /** Count only: the symbol each click drops. */
  symbol?: CountSymbol;
}

export const COUNT_SYMBOLS = ["check", "circle", "square", "cross", "triangle", "diamond"] as const;
export type CountSymbol = (typeof COUNT_SYMBOLS)[number];

export function isCountSymbol(value: unknown): value is CountSymbol {
  return typeof value === "string" && (COUNT_SYMBOLS as readonly string[]).includes(value);
}

/** The part of an annotation object the model reads; `PdfAnnotationObject` satisfies it. */
export interface MarkupAnnotation {
  type: PdfAnnotationSubtype;
  intent?: string;
  subject?: string;
  contents?: string;
  custom?: unknown;
  linePoints?: { start: MarkupPoint; end: MarkupPoint };
  vertices?: MarkupPoint[];
  rect?: { origin: MarkupPoint; size: { width: number; height: number } };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isPositiveNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const isPoint = (value: unknown): value is MarkupPoint =>
  isRecord(value) && typeof value.x === "number" && typeof value.y === "number";

export function isMarkupKind(value: unknown): value is MarkupKind {
  return typeof value === "string" && (MARKUP_KINDS as readonly string[]).includes(value);
}

/** Reads `custom.markup` defensively: the JSON comes from a file and may be anything. */
export function readMarkupCustom(custom: unknown): MarkupCustom | null {
  if (!isRecord(custom) || !isRecord(custom.markup)) return null;
  const raw = custom.markup;
  if (!isMarkupKind(raw.kind)) return null;
  const result: MarkupCustom = { v: 1, kind: raw.kind };
  if (typeof raw.label === "string") result.label = raw.label;
  if (typeof raw.status === "string") result.status = raw.status;
  if (isPositiveNumber(raw.height)) result.height = raw.height;
  if (isPositiveNumber(raw.depth)) result.depth = raw.depth;
  if (Array.isArray(raw.controlPoints) && raw.controlPoints.every(isPoint)) {
    result.controlPoints = raw.controlPoints.map(({ x, y }) => ({ x, y }));
  }
  if (raw.manualContents === true) result.manualContents = true;
  if (isFiniteNumber(raw.leader)) result.leader = raw.leader;
  if (isFiniteNumber(raw.extension) && raw.extension >= 0) result.extension = raw.extension;
  if ((CAPTION_PLACEMENTS as readonly unknown[]).includes(raw.caption)) result.caption = raw.caption as CaptionPlacement;
  if (typeof raw.measured === "string") result.measured = raw.measured;
  if (Array.isArray(raw.cutouts)) {
    const cutouts = raw.cutouts.filter(
      (hole): hole is MarkupPoint[] => Array.isArray(hole) && hole.length >= 3 && hole.every(isPoint),
    );
    if (cutouts.length > 0) result.cutouts = cutouts.map((hole) => hole.map(({ x, y }) => ({ x, y })));
  }
  if (isCountSymbol(raw.symbol)) result.symbol = raw.symbol;
  return result;
}

/** A new `custom` object with `patch` applied to `custom.markup`; other keys are kept. A key set to `undefined` is removed. */
export function mergeMarkupCustom(
  custom: unknown,
  patch: Partial<Omit<MarkupCustom, "v">> & { kind?: MarkupKind },
): Record<string, unknown> {
  const base = isRecord(custom) ? custom : {};
  const existing = isRecord(base.markup) ? base.markup : {};
  const markup: Record<string, unknown> = { ...existing, v: 1, ...patch };
  for (const key of Object.keys(markup)) {
    if (markup[key] === undefined) delete markup[key];
  }
  return { ...base, markup };
}

/**
 * The measurement kind an annotation represents: our own `custom.markup.kind`, else the kind
 * a plain dimension annotation from another program stands for (from `/IT` and the subtype).
 */
export function markupKindOf(annotation: MarkupAnnotation): MarkupKind | null {
  const custom = readMarkupCustom(annotation.custom);
  if (custom) return custom.kind;
  switch (annotation.intent) {
    case "LineDimension":
      return annotation.type === PdfAnnotationSubtype.LINE ? "length" : null;
    case "PolyLineDimension":
      return annotation.type === PdfAnnotationSubtype.POLYLINE ? "polylength" : null;
    case "PolygonDimension":
      return annotation.type === PdfAnnotationSubtype.POLYGON ? "area" : null;
    case "PolyLineAngle":
      return annotation.type === PdfAnnotationSubtype.POLYLINE ? "angle" : null;
    case "PolygonCount":
      return annotation.type === PdfAnnotationSubtype.POLYGON ? "count" : null;
    default:
      return null;
  }
}

/** True for annotations our tools created, as opposed to a dimension annotation read from a file. */
export function isOwnMarkup(annotation: MarkupAnnotation): boolean {
  return readMarkupCustom(annotation.custom) !== null;
}

/** The cutouts of an area or volume markup in page coordinates; empty when it has none. */
export function cutoutPolygons(annotation: MarkupAnnotation): MarkupPoint[][] {
  const custom = readMarkupCustom(annotation.custom);
  const origin = annotation.vertices?.[0];
  if (!custom?.cutouts || !origin || !isClosedKind(custom.kind)) return [];
  return custom.cutouts.map((hole) => hole.map(({ x, y }) => ({ x: origin.x + x, y: origin.y + y })));
}

/** `hole` (page coordinates) stored relative to the outline's first vertex, ready for `custom.markup.cutouts`. */
export function relativeCutout(annotation: MarkupAnnotation, hole: readonly MarkupPoint[]): MarkupPoint[] {
  const origin = annotation.vertices?.[0] ?? { x: 0, y: 0 };
  return hole.map(({ x, y }) => ({ x: x - origin.x, y: y - origin.y }));
}

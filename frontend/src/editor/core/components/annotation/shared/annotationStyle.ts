import {
  PdfAnnotationBorderStyle,
  PdfAnnotationLineEnding,
} from "@embedpdf/models";

/**
 * The line styles on offer, as on/off lengths in line widths. PDF gives an
 * annotation's line only solid or a dash pattern (its bevelled, inset and
 * underlined borders apply to form fields), so every style is one or the other.
 */
export const LINE_STYLE_DASHES = {
  solid: [],
  dashed: [3, 2],
  shortDash: [2, 1],
  longDash: [6, 3],
  dotted: [1, 2],
  dashDot: [4, 2, 1, 2],
  dashDotDot: [4, 2, 1, 2, 1, 2],
  longDashDot: [8, 3, 1, 3],
  longDashShortDash: [8, 3, 3, 3],
} as const satisfies Record<string, readonly number[]>;

export type LineStyleKind = keyof typeof LINE_STYLE_DASHES;

export const LINE_STYLE_KINDS = Object.keys(
  LINE_STYLE_DASHES,
) as LineStyleKind[];

/** A dash must scale with the line or a thick line shows no gaps. */
const dashUnit = (width: number) => Math.max(width, 1);

/** The annotation fields that draw a line in `style` at `width`. */
export function strokeStyleFields(
  style: LineStyleKind,
  width: number,
): { strokeStyle: PdfAnnotationBorderStyle; strokeDashArray?: number[] } {
  if (style === "solid")
    return {
      strokeStyle: PdfAnnotationBorderStyle.SOLID,
      strokeDashArray: undefined,
    };
  const unit = dashUnit(width);
  return {
    strokeStyle: PdfAnnotationBorderStyle.DASHED,
    strokeDashArray: LINE_STYLE_DASHES[style].map((length) => length * unit),
  };
}

/** Reads the line style back from a stored annotation; another program's pattern reads as the nearest of dashed and dotted. */
export function readLineStyle(object: {
  strokeStyle?: PdfAnnotationBorderStyle;
  strokeDashArray?: number[];
  strokeWidth?: number;
  borderWidth?: number;
}): LineStyleKind {
  if (object.strokeStyle !== PdfAnnotationBorderStyle.DASHED) return "solid";
  const unit = dashUnit(object.strokeWidth ?? object.borderWidth ?? 1);
  const stored = object.strokeDashArray ?? [];
  const exact = LINE_STYLE_KINDS.find((kind) => {
    const pattern = LINE_STYLE_DASHES[kind];
    return (
      pattern.length > 0 &&
      pattern.length === stored.length &&
      pattern.every((length, i) => Math.abs(length * unit - stored[i]) < 0.05)
    );
  });
  if (exact) return exact;
  const dash = stored[0];
  // A dot is as long as the line is wide; a dash is at least three times that.
  return dash !== undefined && dash <= unit * 1.5 ? "dotted" : "dashed";
}

export const LINE_ENDING_VALUES = [
  PdfAnnotationLineEnding.None,
  PdfAnnotationLineEnding.OpenArrow,
  PdfAnnotationLineEnding.ClosedArrow,
  PdfAnnotationLineEnding.ROpenArrow,
  PdfAnnotationLineEnding.RClosedArrow,
  PdfAnnotationLineEnding.Circle,
  PdfAnnotationLineEnding.Square,
  PdfAnnotationLineEnding.Diamond,
  PdfAnnotationLineEnding.Butt,
  PdfAnnotationLineEnding.Slash,
] as const;

import {
  PdfAnnotationBorderStyle,
  PdfAnnotationLineEnding,
} from "@embedpdf/models";

export type LineStyleKind = "solid" | "dashed" | "dotted";

/** A dash must scale with the line or a thick line shows no gaps. */
const dashUnit = (width: number) => Math.max(width, 1);

/** The annotation fields that draw a line solid, dashed or dotted at `width`. */
export function strokeStyleFields(
  style: LineStyleKind,
  width: number,
): { strokeStyle: PdfAnnotationBorderStyle; strokeDashArray?: number[] } {
  const unit = dashUnit(width);
  if (style === "dashed")
    return {
      strokeStyle: PdfAnnotationBorderStyle.DASHED,
      strokeDashArray: [unit * 3, unit * 2],
    };
  if (style === "dotted")
    return {
      strokeStyle: PdfAnnotationBorderStyle.DASHED,
      strokeDashArray: [unit, unit * 2],
    };
  return {
    strokeStyle: PdfAnnotationBorderStyle.SOLID,
    strokeDashArray: undefined,
  };
}

/** Reads the line style back from a stored annotation. */
export function readLineStyle(object: {
  strokeStyle?: PdfAnnotationBorderStyle;
  strokeDashArray?: number[];
  strokeWidth?: number;
  borderWidth?: number;
}): LineStyleKind {
  if (object.strokeStyle !== PdfAnnotationBorderStyle.DASHED) return "solid";
  const unit = dashUnit(object.strokeWidth ?? object.borderWidth ?? 1);
  const dash = object.strokeDashArray?.[0];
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

/** Colours offered as one-click presets beside every colour control. */
export const COLOR_PRESETS = [
  "#e53935",
  "#fb8c00",
  "#fdd835",
  "#43a047",
  "#00acc1",
  "#1e88e5",
  "#8e24aa",
  "#ec407a",
  "#6d4c41",
  "#757575",
  "#000000",
  "#ffffff",
] as const;

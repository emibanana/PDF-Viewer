import type { PdfAnnotationObject } from "@embedpdf/models";
import type { CaptionExtras } from "@editor/services/markups/fileMarkupExtras";
import type { MarkupPoint } from "@editor/services/markups/markupModel";
import type { VectorText } from "@editor/services/pdfEdit/appearanceVectors";

/** Helvetica's average glyph width per point of size, to centre a moved value. */
const GLYPH_WIDTH = 0.5;

/**
 * Where another program's dimension value goes, in points from the left and top of `/Rect`: where
 * its appearance put it, or on the middle of the shape once the measured points have moved.
 */
export function placeForeignCaption(
  annotation: PdfAnnotationObject,
  caption: CaptionExtras,
  anchor: MarkupPoint,
  turns: number,
): VectorText[] {
  const { origin } = annotation.rect;
  const { vertices, linePoints } = annotation as {
    vertices?: MarkupPoint[];
    linePoints?: { start: MarkupPoint; end: MarkupPoint };
  };
  const points = vertices ?? (linePoints ? [linePoints.start, linePoints.end] : []);
  const before = caption.geometry.split(" ").map(Number);
  const unmoved =
    before.length === points.length * 2 &&
    points.every(
      (p, i) => Math.abs(p.x - origin.x - before[i * 2]) <= 1 && Math.abs(p.y - origin.y - before[i * 2 + 1]) <= 1,
    );
  const contents = annotation.contents ?? "";
  const [first] = caption.runs;
  if (unmoved) return caption.runs.length === 1 && contents ? [{ ...first, text: contents }] : caption.runs;
  const angle = (-turns * Math.PI) / 2;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const half = (contents.length * first.size * GLYPH_WIDTH) / 2;
  const x = anchor.x - origin.x - cos * half;
  const y = anchor.y - origin.y - sin * half;
  return [{ ...first, text: contents, matrix: [cos, sin, sin, -cos, x, y] }];
}

import { PdfAnnotationSubtype, type PdfAnnotationObject } from "@embedpdf/models";
import { calloutShapeFor } from "@editor/services/markups/calloutShapes";
import type { MarkupPoint } from "@editor/services/markups/markupModel";

/**
 * A callout whose `/Rect` also spans its leader line and has no `/RD` (Bluebeam writes them so):
 * the plugin's renderer can only fill that whole rectangle, while the file's appearance stream
 * knows where the text box really is. Our own callouts always carry `/RD`.
 */
export function isFlatCallout(annotation: PdfAnnotationObject): boolean {
  if (annotation.type !== PdfAnnotationSubtype.FREETEXT) return false;
  const { calloutLine, rectangleDifferences: rd } = annotation;
  if (!calloutLine || calloutLine.length < 2) return false;
  return !rd || (rd.left === 0 && rd.top === 0 && rd.right === 0 && rd.bottom === 0);
}

const LINE_EPSILON = 0.01;

/**
 * Where the leader (`/CL`) of a flat callout must be for the rectangle it is in, or null when it
 * already is there or its shape was not read. The file's leader is fixed within the shape, which
 * has no handles to change it, so a move, undo or redo only needs `/CL` carried along.
 */
export function flatCalloutLine(annotation: PdfAnnotationObject): MarkupPoint[] | null {
  if (!isFlatCallout(annotation) || annotation.type !== PdfAnnotationSubtype.FREETEXT) return null;
  const current = annotation.calloutLine ?? [];
  const shape = calloutShapeFor(annotation.id);
  if (!shape || shape.leader.length !== current.length) return null;
  const { origin } = annotation.rect;
  const wanted = shape.leader.map((point) => ({ x: origin.x + point.x, y: origin.y + point.y }));
  const off = wanted.some((point, i) => Math.abs(point.x - current[i].x) > LINE_EPSILON || Math.abs(point.y - current[i].y) > LINE_EPSILON);
  return off ? wanted : null;
}

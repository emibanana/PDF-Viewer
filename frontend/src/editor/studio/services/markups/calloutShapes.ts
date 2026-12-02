import type { Point, VectorItem } from "@editor/services/pdfEdit/appearanceVectors";

export interface CalloutFont {
  family: string;
  bold: boolean;
  italic: boolean;
}

/**
 * A callout another program drew, as the vectors its appearance stream holds. Positions are in
 * the annotation's own space (points from the left and top of its `/Rect`, y down), so the shape
 * moves with the annotation.
 */
export interface CalloutShape {
  items: VectorItem[];
  /** The callout line (`/CL`) in the same space, so it can be put back where the shape is after a move. */
  leader: Point[];
  /** The `/Contents` the appearance was drawn from, to tell whether the text was edited since. */
  contents: string;
  /** The font each resource name of the appearance stands for. */
  fonts: Record<string, CalloutFont>;
}

const byName = new Map<string, CalloutShape>();

/**
 * Callouts that the annotation plugin cannot lay out (a leader line and no `/RD`, so the text box
 * is not where the rectangle says), read from the PDF when it is opened and keyed by `/NM`.
 */
export function rememberCalloutShapes(entries: Iterable<[string, CalloutShape]>): void {
  for (const [name, shape] of entries) byName.set(name, shape);
}

export function calloutShapeFor(name: string): CalloutShape | undefined {
  return byName.get(name);
}

export function resetCalloutShapesForTests(): void {
  byName.clear();
}

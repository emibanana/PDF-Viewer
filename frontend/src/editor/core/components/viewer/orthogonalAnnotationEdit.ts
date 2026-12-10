import { patching } from "@embedpdf/plugin-annotation";
import { PdfAnnotationSubtype } from "@embedpdf/models";
import type {
  PdfAnnotationObject,
  PdfFreeTextAnnoObject,
  Position,
} from "@embedpdf/models";
import { snapVertexEdit } from "@editor/services/markups/nodeEditSnap";

/**
 * Shift keeps edits of existing markup orthogonal: a move runs along one axis, and a dragged
 * point lines up horizontally or vertically with its neighbours. Resize handles are left to the
 * plugin, where Shift already locks the aspect ratio. Without Shift or Alt a dragged point
 * snaps to the page's drawing, as when drawing (`snapVertexEdit`).
 *
 * The plugin's gestures ignore modifiers, so this wraps the two plugin methods they go
 * through: `updateDrag` (moves, single or group) and `transformAnnotation` (point edits).
 */

/** How near, in PDF points, the pointer must be to a square corner for both sides to align. */
const CORNER_REACH = 8;

interface TransformOptions {
  type: string;
  changes: Partial<PdfAnnotationObject>;
  metadata?: unknown;
}

/** The plugin instance. Must be the instance: its capability and layers call these through it. */
export interface DragEditHost {
  updateDrag: (documentId: string, delta: Position) => Position;
  transformAnnotation: (
    annotation: PdfAnnotationObject,
    options: TransformOptions,
  ) => Partial<PdfAnnotationObject>;
}

let shiftHeld = false;
let altHeld = false;
let tracking = false;

function trackModifiers() {
  if (tracking) return;
  tracking = true;
  const read = (event: KeyboardEvent | PointerEvent) => {
    shiftHeld = event.shiftKey;
    altHeld = event.altKey;
  };
  for (const type of [
    "keydown",
    "keyup",
    "pointerdown",
    "pointermove",
    "pointerup",
  ] as const) {
    window.addEventListener(type, read, { capture: true, passive: true });
  }
  window.addEventListener("blur", () => {
    shiftHeld = false;
    altHeld = false;
  });
}

const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y);

export function alongOneAxis(delta: Position): Position {
  return Math.abs(delta.x) >= Math.abs(delta.y)
    ? { x: delta.x, y: 0 }
    : { x: 0, y: delta.y };
}

function turned({ x, y }: Position, degrees: number): Position {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

/**
 * `point` moved so that its segment to a neighbour is horizontal or vertical on the page, or
 * both segments are when it is close to the square corner. `rotation` is the annotation's, in
 * degrees: its points are stored unrotated.
 */
export function orthogonalPoint(
  point: Position,
  neighbours: Position[],
  rotation = 0,
): Position {
  if (neighbours.length === 0) return point;
  const at = turned(point, rotation);
  const [first, second] = neighbours.map((n) => turned(n, rotation));
  const corners = second
    ? [
        { x: first.x, y: second.y },
        { x: second.x, y: first.y },
      ].filter((corner) => distance(corner, at) <= CORNER_REACH)
    : [];
  const candidates = corners.length
    ? corners
    : [first, second].filter(Boolean).map((n) => {
        const delta = alongOneAxis({ x: at.x - n.x, y: at.y - n.y });
        return { x: n.x + delta.x, y: n.y + delta.y };
      });
  const best = candidates.reduce((a, b) =>
    distance(a, at) <= distance(b, at) ? a : b,
  );
  return turned(best, -rotation);
}

/** The index of the point the gesture moved furthest, or -1 when none moved. */
export function draggedIndex(before: Position[], after: Position[]): number {
  let index = -1;
  let furthest = 0;
  after.forEach((point, i) => {
    const moved = before[i] ? distance(before[i], point) : 0;
    if (moved > furthest) {
      furthest = moved;
      index = i;
    }
  });
  return index;
}

function squaredVertices(
  before: Position[],
  after: Position[],
  closed: boolean,
  rotation: number,
): Position[] {
  const index = draggedIndex(before, after);
  if (index < 0) return after;
  const count = after.length;
  const neighbours = [index - 1, index + 1]
    .map((i) => (closed ? (i + count) % count : i))
    .filter((i) => i >= 0 && i < count && i !== index)
    // A closed shape may repeat its first point; that copy is no neighbour.
    .filter((i) => distance(before[i], before[index]) > 0)
    .map((i) => after[i]);
  const result = [...after];
  result[index] = orthogonalPoint(after[index], neighbours, rotation);
  return result;
}

function squaredCallout(
  annotation: PdfFreeTextAnnoObject,
  changes: Partial<PdfFreeTextAnnoObject>,
): Partial<PdfFreeTextAnnoObject> {
  const before = annotation.calloutLine;
  const after = changes.calloutLine;
  if (!before || !after || !changes.rect) return changes;
  const index = draggedIndex(before.slice(0, 2), after.slice(0, 2));
  if (index < 0) return changes;
  const box = patching.computeTextBoxFromRD(
    changes.rect,
    changes.rectangleDifferences,
  );
  const [tip, knee] = after;
  const center = {
    x: box.origin.x + box.size.width / 2,
    y: box.origin.y + box.size.height / 2,
  };
  const rotation = annotation.rotation ?? 0;
  return patching.calloutVertexConfig.transformAnnotation(annotation, [
    index === 0 ? orthogonalPoint(tip, [knee], rotation) : tip,
    index === 1 ? orthogonalPoint(knee, [tip, center], rotation) : knee,
    box.origin,
    { x: box.origin.x + box.size.width, y: box.origin.y + box.size.height },
  ]);
}

/** The point edit `changes` makes to `annotation`, squared up. Unknown shapes pass through. */
export function orthogonalVertexEdit(
  annotation: PdfAnnotationObject,
  changes: Partial<PdfAnnotationObject>,
): Partial<PdfAnnotationObject> {
  const rotation = annotation.rotation ?? 0;
  switch (annotation.type) {
    case PdfAnnotationSubtype.LINE: {
      const { linePoints } = changes as Partial<typeof annotation>;
      if (!linePoints) return changes;
      const [start, end] = squaredVertices(
        [annotation.linePoints.start, annotation.linePoints.end],
        [linePoints.start, linePoints.end],
        false,
        rotation,
      );
      return { ...changes, linePoints: { start, end } };
    }
    case PdfAnnotationSubtype.POLYLINE:
    case PdfAnnotationSubtype.POLYGON: {
      const { vertices } = changes as Partial<typeof annotation>;
      if (!vertices) return changes;
      return {
        ...changes,
        vertices: squaredVertices(
          annotation.vertices,
          vertices,
          annotation.type === PdfAnnotationSubtype.POLYGON,
          rotation,
        ),
      };
    }
    case PdfAnnotationSubtype.FREETEXT:
      return squaredCallout(
        annotation,
        changes as Partial<PdfFreeTextAnnoObject>,
      );
    default:
      return changes;
  }
}

/** Patches the plugin for its lifetime; it is dropped with its viewer, so there is no undo. */
export function installOrthogonalEditing(host: DragEditHost) {
  trackModifiers();
  const updateDrag = host.updateDrag.bind(host);
  const transform = host.transformAnnotation.bind(host);
  host.updateDrag = (documentId, delta) =>
    updateDrag(documentId, shiftHeld ? alongOneAxis(delta) : delta);
  host.transformAnnotation = (annotation, options) => {
    if (options.type !== "vertex-edit") return transform(annotation, options);
    const squared = shiftHeld
      ? orthogonalVertexEdit(annotation, options.changes)
      : options.changes;
    return transform(annotation, {
      ...options,
      changes: snapVertexEdit(annotation, squared, shiftHeld || altHeld),
    });
  };
}

import type { SnapPoint, SnapSegment } from "@editor/services/markups/snapGeometry";

/** The pdf.js operator codes this reader reacts to; passed in so the parser has no pdf.js import. */
export interface PathOperatorCodes {
  save: number;
  restore: number;
  transform: number;
  constructPath: number;
  endPath: number;
  paintFormXObjectBegin: number;
  paintFormXObjectEnd: number;
}

/** The `DrawOPS` codes of pdf.js's flat path data. */
const MOVE = 0;
const LINE = 1;
const CUBIC = 2;
const QUAD = 3;
const CLOSE = 4;

const CURVE_STEPS = 10;
/** Past this many segments a page is texture, not geometry worth snapping to. */
const MAX_SEGMENTS = 400_000;

export type Matrix = readonly [number, number, number, number, number, number];

/** `first` applied, then `second`: the order a PDF `cm` composes in. */
function concat(first: Matrix, second: Matrix): Matrix {
  const [a1, b1, c1, d1, e1, f1] = first;
  const [a2, b2, c2, d2, e2, f2] = second;
  return [
    a1 * a2 + b1 * c2,
    a1 * b2 + b1 * d2,
    c1 * a2 + d1 * c2,
    c1 * b2 + d1 * d2,
    e1 * a2 + f1 * c2 + e2,
    e1 * b2 + f1 * d2 + f2,
  ];
}

const isMatrix = (value: unknown): value is Matrix =>
  (Array.isArray(value) || ArrayBuffer.isView(value)) && (value as ArrayLike<unknown>).length === 6;

const toMatrix = (value: ArrayLike<number>): Matrix => [value[0], value[1], value[2], value[3], value[4], value[5]];

/**
 * Reads the line and curve segments a pdf.js operator list paints, as page points. `base` is
 * the page viewport's transform (user space to y-down page points). Clip-only paths are
 * skipped, as is everything past `MAX_SEGMENTS`.
 */
export function segmentsFromOperatorList(
  fnArray: ArrayLike<number>,
  argsArray: ArrayLike<unknown>,
  codes: PathOperatorCodes,
  base: Matrix,
): SnapSegment[] {
  const segments: SnapSegment[] = [];
  const stack: Matrix[] = [];
  let ctm: Matrix = base;
  const project = (x: number, y: number): SnapPoint => ({
    x: ctm[0] * x + ctm[2] * y + ctm[4],
    y: ctm[1] * x + ctm[3] * y + ctm[5],
  });

  const flatten = (from: SnapPoint, to: SnapPoint, at: (t: number) => SnapPoint) => {
    let previous = from;
    for (let step = 1; step <= CURVE_STEPS; step++) {
      const point = step === CURVE_STEPS ? to : at(step / CURVE_STEPS);
      if (point.x !== previous.x || point.y !== previous.y) {
        segments.push({ a: previous, b: point, endA: step === 1, endB: step === CURVE_STEPS, curve: true });
      }
      previous = point;
    }
  };

  const addPath = (data: ArrayLike<number>) => {
    let start: SnapPoint = { x: 0, y: 0 };
    let current = start;
    let i = 0;
    const line = (to: SnapPoint) => {
      if (to.x !== current.x || to.y !== current.y) segments.push({ a: current, b: to, endA: true, endB: true, curve: false });
      current = to;
    };
    while (i < data.length && segments.length < MAX_SEGMENTS) {
      switch (data[i++]) {
        case MOVE:
          current = start = project(data[i++], data[i++]);
          break;
        case LINE:
          line(project(data[i++], data[i++]));
          break;
        case CUBIC: {
          const c1 = project(data[i++], data[i++]);
          const c2 = project(data[i++], data[i++]);
          const to = project(data[i++], data[i++]);
          const from = current;
          flatten(from, to, (t) => {
            const u = 1 - t;
            return {
              x: u * u * u * from.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * to.x,
              y: u * u * u * from.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * to.y,
            };
          });
          current = to;
          break;
        }
        case QUAD: {
          const c = project(data[i++], data[i++]);
          const to = project(data[i++], data[i++]);
          const from = current;
          flatten(from, to, (t) => {
            const u = 1 - t;
            return { x: u * u * from.x + 2 * u * t * c.x + t * t * to.x, y: u * u * from.y + 2 * u * t * c.y + t * t * to.y };
          });
          current = to;
          break;
        }
        case CLOSE:
          line(start);
          break;
        default:
          return;
      }
    }
  };

  for (let index = 0; index < fnArray.length && segments.length < MAX_SEGMENTS; index++) {
    const op = fnArray[index];
    const args = argsArray[index];
    if (op === codes.save) stack.push(ctm);
    else if (op === codes.restore) ctm = stack.pop() ?? ctm;
    else if (op === codes.transform && isMatrix(args)) ctm = concat(toMatrix(args), ctm);
    else if (op === codes.paintFormXObjectBegin) {
      stack.push(ctm);
      if (Array.isArray(args) && isMatrix(args[0])) ctm = concat(toMatrix(args[0]), ctm);
    } else if (op === codes.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if (op === codes.constructPath && Array.isArray(args) && args[0] !== codes.endPath) {
      const data = Array.isArray(args[1]) ? args[1][0] : null;
      if (data && typeof data.length === "number") addPath(data as ArrayLike<number>);
    }
  }
  return segments;
}

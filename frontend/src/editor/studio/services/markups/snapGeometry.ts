export interface SnapPoint {
  x: number;
  y: number;
}

/**
 * One straight piece of page content, in page points. Curves arrive flattened into pieces
 * flagged `curve`: only the ends of the whole curve are endpoints, and a flattened piece has
 * no meaningful midpoint.
 */
export interface SnapSegment {
  a: SnapPoint;
  b: SnapPoint;
  endA: boolean;
  endB: boolean;
  curve: boolean;
}

export type Axis = "horizontal" | "vertical";

export type SnapKind = "endpoint" | "intersection" | "midpoint" | "centre" | "nearest";

export type SnapModes = Record<SnapKind, boolean>;

export const ALL_SNAP_MODES: SnapModes = { endpoint: true, intersection: true, midpoint: true, centre: true, nearest: true };

/** What a fresh install uses: Nearest lands on the surface of a thick line, so it is opt-in. */
export const DEFAULT_SNAP_MODES: SnapModes = { ...ALL_SNAP_MODES, nearest: false };

export interface SnapResult {
  point: SnapPoint;
  kind: SnapKind;
}

export interface SnapIndex {
  segments: readonly SnapSegment[];
  cells: Map<number, number[]>;
}

/** Page points per grid cell; a query looks at the cells its radius touches. */
const CELL = 24;
/** A segment longer than this many cells on an axis is entered along its length, not by its box. */
const MAX_CELLS_PER_AXIS = 64;
/** Intersections are tested among this many nearest candidates, which bounds a dense hatch to a fixed cost. */
const MAX_INTERSECTION_CANDIDATES = 48;
/** Two parallel edges closer than this, in page points, are read as the two sides of one thick line. */
const CENTRE_MAX_GAP = 12;
/** Largest sine of the angle between two edges that still counts as parallel. */
const PARALLEL_SLACK = 0.01;

const cellKey = (cx: number, cy: number) => (cx + 32768) * 65536 + (cy + 32768);

export function buildSnapIndex(segments: readonly SnapSegment[]): SnapIndex {
  const cells = new Map<number, number[]>();
  const add = (cx: number, cy: number, id: number) => {
    const key = cellKey(cx, cy);
    const bucket = cells.get(key);
    if (bucket) {
      if (bucket[bucket.length - 1] !== id) bucket.push(id);
    } else cells.set(key, [id]);
  };
  segments.forEach((segment, id) => {
    const x0 = Math.floor(Math.min(segment.a.x, segment.b.x) / CELL);
    const x1 = Math.floor(Math.max(segment.a.x, segment.b.x) / CELL);
    const y0 = Math.floor(Math.min(segment.a.y, segment.b.y) / CELL);
    const y1 = Math.floor(Math.max(segment.a.y, segment.b.y) / CELL);
    if (x1 - x0 > MAX_CELLS_PER_AXIS || y1 - y0 > MAX_CELLS_PER_AXIS) {
      const steps = (Math.max(x1 - x0, y1 - y0) + 1) * 2;
      for (let step = 0; step <= steps; step++) {
        const t = step / steps;
        add(
          Math.floor((segment.a.x + (segment.b.x - segment.a.x) * t) / CELL),
          Math.floor((segment.a.y + (segment.b.y - segment.a.y) * t) / CELL),
          id,
        );
      }
      return;
    }
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) add(cx, cy, id);
  });
  return { segments, cells };
}

/** The point of segment `a`-`b` closest to `p`, with its distance. */
export function closestPointOnSegment(a: SnapPoint, b: SnapPoint, p: SnapPoint): { point: SnapPoint; distance: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  const point = { x: a.x + dx * t, y: a.y + dy * t };
  return { point, distance: Math.hypot(p.x - point.x, p.y - point.y) };
}

/** Where two segments cross, or null when they are parallel or do not reach each other. */
export function intersectSegments(s: SnapSegment, o: SnapSegment): SnapPoint | null {
  const rx = s.b.x - s.a.x;
  const ry = s.b.y - s.a.y;
  const qx = o.b.x - o.a.x;
  const qy = o.b.y - o.a.y;
  const denominator = rx * qy - ry * qx;
  if (Math.abs(denominator) < 1e-9) return null;
  const ex = o.a.x - s.a.x;
  const ey = o.a.y - s.a.y;
  const t = (ex * qy - ey * qx) / denominator;
  const u = (ex * ry - ey * rx) / denominator;
  const slack = 1e-9;
  if (t < -slack || t > 1 + slack || u < -slack || u > 1 + slack) return null;
  return { x: s.a.x + rx * t, y: s.a.y + ry * t };
}

function candidateIds(index: SnapIndex, p: SnapPoint, radius: number): number[] {
  const found = new Set<number>();
  const x0 = Math.floor((p.x - radius) / CELL);
  const x1 = Math.floor((p.x + radius) / CELL);
  const y0 = Math.floor((p.y - radius) / CELL);
  const y1 = Math.floor((p.y + radius) / CELL);
  for (let cx = x0; cx <= x1; cx++) {
    for (let cy = y0; cy <= y1; cy++) {
      for (const id of index.cells.get(cellKey(cx, cy)) ?? []) found.add(id);
    }
  }
  return [...found];
}

interface Candidate {
  point: SnapPoint;
  distance: number;
}

function closest(candidates: Candidate[]): Candidate | null {
  let best: Candidate | null = null;
  for (const candidate of candidates) if (!best || candidate.distance < best.distance) best = candidate;
  return best;
}

/** Where segment `s` crosses the horizontal or vertical line through `p`; null when parallel to it or short of it. */
function crossAxis(s: SnapSegment, p: SnapPoint, axis: Axis): SnapPoint | null {
  const horizontal = axis === "horizontal";
  const from = horizontal ? s.a.y : s.a.x;
  const span = horizontal ? s.b.y - s.a.y : s.b.x - s.a.x;
  if (Math.abs(span) < 1e-9) return null;
  const t = ((horizontal ? p.y : p.x) - from) / span;
  if (t < 0 || t > 1) return null;
  const x = s.a.x + (s.b.x - s.a.x) * t;
  const y = s.a.y + (s.b.y - s.a.y) * t;
  return horizontal ? { x, y: p.y } : { x: p.x, y };
}

interface CentreLine extends SnapSegment {
  /** Ids of the two edges it lies between. */
  edges: [number, number];
}

/** The centre lines of every pair of edges around `p` that look like one thick line. */
function centreLines(
  index: SnapIndex,
  near: readonly { id: number; segment: SnapSegment }[],
  p: SnapPoint,
  radius: number,
): CentreLine[] {
  const byDistance = (ids: number[]) =>
    ids
      .map((id) => ({
        id,
        segment: index.segments[id],
        distance: closestPointOnSegment(index.segments[id].a, index.segments[id].b, p).distance,
      }))
      .sort((x, y) => x.distance - y.distance)
      .slice(0, MAX_INTERSECTION_CANDIDATES);
  const partners = byDistance(candidateIds(index, p, radius + CENTRE_MAX_GAP)).filter((entry) => !entry.segment.curve);
  const lines: CentreLine[] = [];
  for (const edge of byDistance(near.map(({ id }) => id))) {
    for (const partner of partners) {
      if (partner.id === edge.id) continue;
      const line = centreSegment(edge.segment, partner.segment);
      if (line) lines.push({ ...line, edges: [edge.id, partner.id] });
    }
  }
  return lines;
}

/**
 * Where `p` lands on `segment`: its closest point, or with an axis the point where the axis
 * crosses it (or its closest point when it runs along the axis). Nothing when out of reach.
 */
function alongSegment(
  segment: SnapSegment,
  p: SnapPoint,
  axis: Axis | undefined,
  reach: (point: SnapPoint) => Candidate[],
): Candidate[] {
  const { point, distance } = closestPointOnSegment(segment.a, segment.b, p);
  if (!axis) return [{ point, distance }];
  const crossing = crossAxis(segment, p, axis);
  if (crossing) return reach(crossing);
  const parallel = Math.abs(axis === "horizontal" ? segment.b.y - segment.a.y : segment.b.x - segment.a.x) < 1e-9;
  return parallel ? reach(point) : [];
}

/**
 * The middle line of a thick line drawn as two parallel edges `s` and `o`, over the stretch where
 * they face each other; null when they are not parallel, touch, or are further apart than a line
 * is thick.
 */
export function centreSegment(s: SnapSegment, o: SnapSegment): SnapSegment | null {
  if (s.curve || o.curve) return null;
  const length = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
  const otherLength = Math.hypot(o.b.x - o.a.x, o.b.y - o.a.y);
  if (length < 1e-9 || otherLength < 1e-9) return null;
  const ux = (s.b.x - s.a.x) / length;
  const uy = (s.b.y - s.a.y) / length;
  if (Math.abs(ux * (o.b.y - o.a.y) - uy * (o.b.x - o.a.x)) / otherLength > PARALLEL_SLACK) return null;
  const offset = (o.a.x - s.a.x) * -uy + (o.a.y - s.a.y) * ux;
  if (Math.abs(offset) < 0.05 || Math.abs(offset) > CENTRE_MAX_GAP) return null;
  const alongA = (o.a.x - s.a.x) * ux + (o.a.y - s.a.y) * uy;
  const alongB = (o.b.x - s.a.x) * ux + (o.b.y - s.a.y) * uy;
  const from = Math.max(0, Math.min(alongA, alongB));
  const to = Math.min(length, Math.max(alongA, alongB));
  if (to - from <= 0) return null;
  const at = (t: number): SnapPoint => ({ x: s.a.x + ux * t - (uy * offset) / 2, y: s.a.y + uy * t + (ux * offset) / 2 });
  return { a: at(from), b: at(to), endA: true, endB: true, curve: false };
}

/**
 * The snap point for `p` within `radius` page points. A corner or crossing beats a midpoint,
 * which beats any point along a line, so a click near a vertex lands on it rather than on the
 * line running through it. Null when nothing is in reach or every mode is off. The middle of a
 * thick line (two parallel edges) is a "centre" snap and ranks above its edges' own midpoints.
 *
 * With `axis` the result stays on the horizontal or vertical line through `p` (Shift while
 * drawing): a feature within reach is projected onto that line, and a line the axis crosses
 * snaps where it crosses.
 */
export function findSnap(
  index: SnapIndex,
  p: SnapPoint,
  radius: number,
  modes: SnapModes = ALL_SNAP_MODES,
  axis?: Axis,
): SnapResult | null {
  const ids = candidateIds(index, p, radius);
  if (ids.length === 0) return null;
  const near = ids
    .map((id) => {
      const segment = index.segments[id];
      return { id, segment, ...closestPointOnSegment(segment.a, segment.b, p) };
    })
    .filter((entry) => entry.distance <= radius);
  if (near.length === 0) return null;

  const onAxis = (point: SnapPoint): SnapPoint =>
    axis === "horizontal" ? { x: point.x, y: p.y } : axis === "vertical" ? { x: p.x, y: point.y } : point;
  const reach = (point: SnapPoint): Candidate[] => {
    const landed = onAxis(point);
    const distance = Math.hypot(landed.x - p.x, landed.y - p.y);
    return distance <= radius && Math.hypot(point.x - p.x, point.y - p.y) <= radius ? [{ point: landed, distance }] : [];
  };

  if (modes.endpoint) {
    const ends = near.flatMap(({ segment }) => [
      ...(segment.endA ? reach(segment.a) : []),
      ...(segment.endB ? reach(segment.b) : []),
    ]);
    const best = closest(ends);
    if (best) return { point: best.point, kind: "endpoint" };
  }

  if (modes.intersection && near.length > 1) {
    const nearest = [...near].sort((x, y) => x.distance - y.distance).slice(0, MAX_INTERSECTION_CANDIDATES);
    const crossings: Candidate[] = [];
    for (let i = 0; i < nearest.length; i++) {
      for (let j = i + 1; j < nearest.length; j++) {
        const crossing = intersectSegments(nearest[i].segment, nearest[j].segment);
        if (crossing) crossings.push(...reach(crossing));
      }
    }
    const best = closest(crossings);
    if (best) return { point: best.point, kind: "intersection" };
  }

  const centres = modes.centre ? centreLines(index, near, p, radius) : [];
  if (centres.length > 0) {
    const along = closest(centres.flatMap((line) => alongSegment(line, p, axis, reach)));
    if (along) return { point: along.point, kind: "centre" };
  }

  if (modes.midpoint) {
    const edges = new Set(centres.flatMap((line) => line.edges));
    const middles = near
      .filter(({ id, segment }) => !segment.curve && !edges.has(id))
      .flatMap(({ segment }) => reach({ x: (segment.a.x + segment.b.x) / 2, y: (segment.a.y + segment.b.y) / 2 }));
    const best = closest(middles);
    if (best) return { point: best.point, kind: "midpoint" };
  }

  if (modes.nearest) {
    const best = closest(near.flatMap(({ segment }) => alongSegment(segment, p, axis, reach)));
    if (best) return { point: best.point, kind: "nearest" };
  }
  return null;
}

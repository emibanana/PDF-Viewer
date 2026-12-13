interface Point {
  x: number;
  y: number;
}

/** Revu draws its arrowheads six line widths long, shorter than the engine's nine. */
const LENGTH_PER_WIDTH = 6;
const HALF_ANGLE = Math.PI / 6;

/** The arrowhead at `tip` of a line arriving from `from`: one wing, the tip, the other wing. */
export function arrowHead(tip: Point, from: Point, width: number): [Point, Point, Point] {
  const back = Math.atan2(from.y - tip.y, from.x - tip.x);
  const length = Math.max(width, 1) * LENGTH_PER_WIDTH;
  const wing = (angle: number) => ({
    x: tip.x + length * Math.cos(angle),
    y: tip.y + length * Math.sin(angle),
  });
  return [wing(back + HALF_ANGLE), tip, wing(back - HALF_ANGLE)];
}

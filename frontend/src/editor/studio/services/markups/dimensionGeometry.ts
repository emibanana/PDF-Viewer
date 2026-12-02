import type { CaptionPlacement, MarkupPoint } from "@editor/services/markups/markupModel";

/**
 * A Length drawn as Bluebeam Revu and Acrobat draw a `LineDimension`: the measured points are
 * joined by extension (leader) lines to a dimension line offset from them, which ends in arrows
 * and carries the value as a caption, breaking the line around it. The numbers are the ones Revu
 * writes: `/LL` 10, `/LLE` 2, a 1 pt line, 12 pt Helvetica, arrowheads 7.8 long and 9 wide per
 * point of line width.
 *
 * Pure geometry, shared by the on-screen renderer (page space, y down) and the saved appearance
 * stream (PDF space, y up); `yDown` says which one the points are in.
 */
export const DEFAULT_LEADER = 10;
export const DEFAULT_EXTENSION = 2;
export const DEFAULT_CAPTION_SIZE = 12;

export interface DimensionStyle {
  /** `/LL`: how far the dimension line sits from the measured points; the sign picks the side. */
  leader: number;
  /** `/LLE`: how far the leader lines run on past the dimension line. */
  extension: number;
  caption: CaptionPlacement;
  captionSize: number;
  /** Line width; the arrowheads scale with it. */
  strokeWidth: number;
}

export const DEFAULT_DIMENSION_STYLE: DimensionStyle = {
  leader: DEFAULT_LEADER,
  extension: DEFAULT_EXTENSION,
  caption: "inline",
  captionSize: DEFAULT_CAPTION_SIZE,
  strokeWidth: 1,
};

export type Segment = readonly [MarkupPoint, MarkupPoint];

export interface DimensionGeometry {
  /** The extension lines, from each measured point out past the dimension line. */
  leaders: Segment[];
  /** The dimension line: two pieces around an inline caption, else one. */
  line: Segment[];
  /** Closed arrowheads at both ends of the dimension line: tip, then the two base corners. */
  arrows: [MarkupPoint, MarkupPoint, MarkupPoint][];
  caption: {
    /** The caption's reference point; the text's baseline starts at {@link captionOrigin}. */
    center: MarkupPoint;
    /** Reading angle in radians, in the space of the points, kept within a quarter turn either side of level. */
    angle: number;
    width: number;
    height: number;
  } | null;
  /** The dimension line's middle, where the offset handle sits. */
  middle: MarkupPoint;
  /** Everything above, plus a margin. */
  bounds: { left: number; top: number; right: number; bottom: number };
}

/** Helvetica advance widths per 1000 em for what a measured value is made of. */
const ADVANCE: Record<string, number> = {
  " ": 278,
  ",": 278,
  ".": 278,
  "-": 333,
  "/": 278,
  ":": 278,
  m: 833,
  c: 500,
  k: 500,
  q: 500,
  s: 500,
  "²": 333,
  "³": 333,
  "°": 400,
};
const DIGIT_ADVANCE = 556;
const FALLBACK_ADVANCE = 556;

/** Width of `text` in Helvetica at `size`; close enough to place the gap in the line, not to lay out type. */
export function captionWidth(text: string, size: number): number {
  let total = 0;
  for (const char of text) total += ADVANCE[char] ?? (/[0-9]/.test(char) ? DIGIT_ADVANCE : FALLBACK_ADVANCE);
  return (total * size) / 1000;
}

const ARROW_LENGTH = 7.8;
const ARROW_HALF_WIDTH = 4.5;
const CAPTION_GAP_PADDING = 4;
/** An inline caption sits on the dimension line; a top one this many font sizes above it. */
const TOP_CAPTION_RISE = 0.7;
const MARGIN = 2;

const sub = (a: MarkupPoint, b: MarkupPoint): MarkupPoint => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: MarkupPoint, b: MarkupPoint, k = 1): MarkupPoint => ({ x: a.x + b.x * k, y: a.y + b.y * k });

/**
 * Reading angle for text along `direction`, in the space of the points, chosen so it is never
 * upside down on the page as displayed: `turns` quarter turns clockwise turn the angle on screen
 * by that much more in y-down space and that much less in y-up space.
 */
function readableAngle(direction: MarkupPoint, turns: number, yDown: boolean): number {
  const angle = Math.atan2(direction.y, direction.x);
  const shown = angle + (yDown ? turns : -turns) * (Math.PI / 2);
  const wrapped = Math.atan2(Math.sin(shown), Math.cos(shown));
  if (wrapped > Math.PI / 2) return angle - Math.PI;
  if (wrapped <= -Math.PI / 2) return angle + Math.PI;
  return angle;
}

/** Helvetica's ascender and descender, as a share of the font size, for the box a caption fills. */
const ASCENT = 0.75;
const DESCENT = 0.25;
/** A caption's baseline sits this share of the font size on the reading side of the dimension line's centre, as Revu sets it. */
const BASELINE_DROP = 0.5;

/** The unit vectors along a caption's reading direction and towards the bottom of its glyphs. */
function captionAxes(angle: number, yDown: boolean): { across: MarkupPoint; down: MarkupPoint } {
  return {
    across: { x: Math.cos(angle), y: Math.sin(angle) },
    down: yDown ? { x: -Math.sin(angle), y: Math.cos(angle) } : { x: Math.sin(angle), y: -Math.cos(angle) },
  };
}

/** Where the caption's text starts: the left end of its baseline, in the space of `yDown`. */
export function captionOrigin(caption: NonNullable<DimensionGeometry["caption"]>, yDown: boolean): MarkupPoint {
  const { across, down } = captionAxes(caption.angle, yDown);
  return add(add(caption.center, across, -caption.width / 2), down, BASELINE_DROP * caption.height);
}

/**
 * The drawn parts of a dimension from `start` to `end`, or null when the two points coincide.
 * `text` is the caption (ignored when the style says none). A caption that does not fit between
 * the arrowheads moves above the line instead of breaking it. `turns` is how many quarter turns
 * clockwise the page is displayed: the caption reads upright there, as Revu sets it.
 */
export function dimensionGeometry(
  start: MarkupPoint,
  end: MarkupPoint,
  style: DimensionStyle,
  text: string,
  yDown: boolean,
  turns = 0,
): DimensionGeometry | null {
  const delta = sub(end, start);
  const length = Math.hypot(delta.x, delta.y);
  if (length < 1e-6) return null;
  const direction = { x: delta.x / length, y: delta.y / length };
  // The side PDF calls counter-clockwise of the line's direction; y flips with the space.
  const normal = yDown ? { x: direction.y, y: -direction.x } : { x: -direction.y, y: direction.x };
  const { leader, extension, strokeWidth } = style;

  const from = add(start, normal, leader);
  const to = add(end, normal, leader);
  const hasLeaders = Math.abs(leader) > 1e-6;
  const reach = leader + Math.sign(leader || 1) * extension;
  const leaders: Segment[] = hasLeaders
    ? [
        [start, add(start, normal, reach)],
        [end, add(end, normal, reach)],
      ]
    : [];

  const tipFrom = add(from, direction, strokeWidth);
  const tipTo = add(to, direction, -strokeWidth);
  const arrowLength = ARROW_LENGTH * strokeWidth;
  const arrowHalf = ARROW_HALF_WIDTH * strokeWidth;
  const arrow = (tip: MarkupPoint, inward: MarkupPoint): [MarkupPoint, MarkupPoint, MarkupPoint] => {
    const base = add(tip, inward, arrowLength);
    return [tip, add(base, normal, arrowHalf), add(base, normal, -arrowHalf)];
  };
  const arrows: DimensionGeometry["arrows"] = [arrow(tipFrom, direction), arrow(tipTo, { x: -direction.x, y: -direction.y })];

  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const angle = readableAngle(direction, turns, yDown);
  const wanted = style.caption !== "none" && text.length > 0;
  const width = wanted ? captionWidth(text, style.captionSize) : 0;
  const gap = width + CAPTION_GAP_PADDING;
  const room = length - 2 * (arrowLength + strokeWidth);
  const placement: CaptionPlacement = !wanted ? "none" : style.caption === "inline" && gap <= room ? "inline" : "top";

  let line: Segment[] = [[tipFrom, tipTo]];
  let caption: DimensionGeometry["caption"] = null;
  if (placement === "inline") {
    const half = gap / 2;
    line = [
      [tipFrom, add(middle, direction, -half)],
      [add(middle, direction, half), tipTo],
    ];
    caption = { center: middle, angle, width, height: style.captionSize };
  } else if (placement === "top") {
    const up = yDown ? { x: Math.sin(angle), y: -Math.cos(angle) } : { x: -Math.sin(angle), y: Math.cos(angle) };
    const rise = style.captionSize * TOP_CAPTION_RISE + strokeWidth;
    caption = { center: add(middle, up, rise), angle, width, height: style.captionSize };
  }

  const points: MarkupPoint[] = [start, end, from, to, ...leaders.flat(), ...arrows.flat()];
  if (caption) {
    const origin = captionOrigin(caption, yDown);
    const { across, down } = captionAxes(caption.angle, yDown);
    const size = caption.height;
    for (const along of [0, caption.width]) {
      for (const drop of [-ASCENT * size, DESCENT * size]) points.push(add(add(origin, across, along), down, drop));
    }
  }
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const half = strokeWidth / 2 + MARGIN;
  return {
    leaders,
    line,
    arrows,
    caption,
    middle,
    bounds: { left: Math.min(...xs) - half, top: Math.min(...ys) - half, right: Math.max(...xs) + half, bottom: Math.max(...ys) + half },
  };
}

/** The signed distance of `point` from the line through `start` and `end`, on the side positive `leader` puts the dimension line. */
export function leaderFromPoint(start: MarkupPoint, end: MarkupPoint, point: MarkupPoint, yDown: boolean): number {
  const delta = sub(end, start);
  const length = Math.hypot(delta.x, delta.y);
  if (length < 1e-6) return 0;
  const direction = { x: delta.x / length, y: delta.y / length };
  const normal = yDown ? { x: direction.y, y: -direction.x } : { x: -direction.y, y: direction.x };
  const rel = sub(point, start);
  return rel.x * normal.x + rel.y * normal.y;
}

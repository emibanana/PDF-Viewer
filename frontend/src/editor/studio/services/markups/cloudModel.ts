import { PdfAnnotationSubtype } from "@embedpdf/models";

export type CloudToolId = "cloudRectangle" | "cloudEllipse" | "cloudPolygon" | "cloudPlus";

export interface CloudToolSpec {
  id: CloudToolId;
  /** Cloud+: drawing the cloud is followed by placing a callout text box whose leader points at it. */
  callout?: boolean;
  /** The plugin tool this one is built on, which supplies the drawing handler and editing behaviour. */
  baseToolId: "square" | "circle" | "polygon";
  subtype: PdfAnnotationSubtype.SQUARE | PdfAnnotationSubtype.CIRCLE | PdfAnnotationSubtype.POLYGON;
  /** `/Subj` of a new cloud; the Markups List groups by it. */
  subject: string;
}

/** Revu's `/Subj` for both halves of a Cloud+, the cloud and its text box. */
export const CLOUD_PLUS_SUBJECT = "Cloud+";
export const CLOUD_PLUS_TOOL_ID: CloudToolId = "cloudPlus";

/** The red Revu draws a Cloud+ and its text in. */
export const CLOUD_PLUS_COLOR = "#FF0000";

export const CLOUD_TOOL_SPECS: readonly CloudToolSpec[] = [
  { id: "cloudRectangle", baseToolId: "square", subtype: PdfAnnotationSubtype.SQUARE, subject: "Cloud" },
  { id: "cloudEllipse", baseToolId: "circle", subtype: PdfAnnotationSubtype.CIRCLE, subject: "Cloud" },
  { id: "cloudPolygon", baseToolId: "polygon", subtype: PdfAnnotationSubtype.POLYGON, subject: "Cloud" },
  {
    id: "cloudPlus",
    callout: true,
    baseToolId: "square",
    subtype: PdfAnnotationSubtype.SQUARE,
    subject: CLOUD_PLUS_SUBJECT,
  },
];

export interface CalloutRect {
  origin: { x: number; y: number };
  size: { width: number; height: number };
}

export interface CloudPoint {
  x: number;
  y: number;
}

/** The text box Revu starts a Cloud+ with, in page points. */
const CALLOUT_SIZE = { width: 126, height: 22 };
/** How far the leader runs level into the box after its bend, as in Revu's callouts. */
const KNEE_RUN = 19.8;
/** Room around the leader inside the annotation's rect. */
const LEADER_PAD = 5.5;

/** The four corners of a cloud rectangle in Revu's order: top left, bottom left, bottom right, top right (y down). */
export function cloudVertices(rect: CalloutRect): CloudPoint[] {
  const { x, y } = rect.origin;
  const { width, height } = rect.size;
  return [
    { x, y },
    { x, y: y + height },
    { x: x + width, y: y + height },
    { x: x + width, y },
  ];
}

/** The point on the rectangle's outline nearest to `point`, which may lie inside or outside it. */
export function nearestEdgePoint(rect: CalloutRect, point: CloudPoint): CloudPoint {
  const left = rect.origin.x;
  const top = rect.origin.y;
  const right = left + rect.size.width;
  const bottom = top + rect.size.height;
  const inside = point.x > left && point.x < right && point.y > top && point.y < bottom;
  if (!inside) return { x: Math.min(Math.max(point.x, left), right), y: Math.min(Math.max(point.y, top), bottom) };
  const gaps = [
    { distance: point.x - left, edge: { x: left, y: point.y } },
    { distance: right - point.x, edge: { x: right, y: point.y } },
    { distance: point.y - top, edge: { x: point.x, y: top } },
    { distance: bottom - point.y, edge: { x: point.x, y: bottom } },
  ];
  return gaps.reduce((best, gap) => (gap.distance < best.distance ? gap : best)).edge;
}

/**
 * Where Cloud+'s text box and leader go once the pointer is at `cursor`, in page points with y
 * down, in the shape the plugin's callout annotation expects: `rect` covers the box and leader,
 * `rectangleDifferences` insets it back to the box, and the leader is `[tip, knee, box edge]`.
 * As in Revu the leader starts on the cloud's outline, bends once and runs level into the middle
 * of the box's near side, with the box beside the pointer.
 */
export function calloutGeometry(
  cloud: CalloutRect,
  cursor: CloudPoint,
  turns = 0,
) {
  // The box holds its text upright as the page is shown, so on a page turned sideways it is stood on end.
  const sideways = turns % 2 !== 0;
  const width = sideways ? CALLOUT_SIZE.height : CALLOUT_SIZE.width;
  const height = sideways ? CALLOUT_SIZE.width : CALLOUT_SIZE.height;
  const tip = nearestEdgePoint(cloud, cursor);
  const toRight = cursor.x >= tip.x;
  const box = { x: toRight ? cursor.x : cursor.x - width, y: cursor.y - height / 2 };
  const edge = { x: toRight ? box.x : box.x + width, y: cursor.y };
  const knee = { x: edge.x + (toRight ? -KNEE_RUN : KNEE_RUN), y: cursor.y };
  const xs = [box.x, box.x + width, tip.x, knee.x, edge.x];
  const ys = [box.y, box.y + height, tip.y, knee.y, edge.y];
  const left = Math.min(...xs) - LEADER_PAD;
  const top = Math.min(...ys) - LEADER_PAD;
  const rect: CalloutRect = {
    origin: { x: left, y: top },
    size: { width: Math.max(...xs) + LEADER_PAD - left, height: Math.max(...ys) + LEADER_PAD - top },
  };
  return {
    textBox: { origin: box, size: { width, height } },
    rect,
    rectangleDifferences: {
      left: box.x - left,
      top: box.y - top,
      right: rect.origin.x + rect.size.width - (box.x + width),
      bottom: rect.origin.y + rect.size.height - (box.y + height),
    },
    calloutLine: [tip, knee, edge],
  };
}

/** Scallop size written to `/BE /I`; 1 is gentle, 2 is the pronounced cloud Revu draws by default. */
export const DEFAULT_CLOUD_INTENSITY = 2;

/** `custom.cloud` of a cloud sized from its file: the file's own `/BE /I`, and the one it is drawn with. */
export interface CloudSize {
  file: number;
  drawn: number;
}

interface SizedCloud {
  type: PdfAnnotationSubtype;
  cloudyBorderIntensity?: number;
  strokeWidth?: number;
  rotation?: number;
  vertices?: CloudPoint[];
  rect: CalloutRect;
  custom?: unknown;
}

/**
 * The fields that make a redrawn cloud keep the scallop size the file drew it with, or null when it
 * already would. Revu sizes a cloud by the room `/Rect` leaves around the shape, not by `/BE /I`;
 * the engine leaves `4 * I + width` of room.
 */
export function cloudSizeWrite(cloud: SizedCloud): { cloudyBorderIntensity: number; custom: Record<string, unknown> } | null {
  const { type, cloudyBorderIntensity: file = 0, strokeWidth = 1, rotation, vertices, rect } = cloud;
  if (type !== PdfAnnotationSubtype.POLYGON || file <= 0 || rotation || !vertices?.length) return null;
  const xs = vertices.map((p) => p.x);
  const ys = vertices.map((p) => p.y);
  const gaps = [
    Math.min(...xs) - rect.origin.x,
    Math.min(...ys) - rect.origin.y,
    rect.origin.x + rect.size.width - Math.max(...xs),
    rect.origin.y + rect.size.height - Math.max(...ys),
  ].sort((a, b) => a - b);
  // The median: a corner curl can reach further than the sides do.
  const room = (gaps[1] + gaps[2]) / 2;
  const drawn = (room - strokeWidth) / 4;
  if (drawn <= 0 || Math.abs(room - (4 * file + strokeWidth)) <= 1) return null;
  const custom = typeof cloud.custom === "object" && cloud.custom ? cloud.custom : {};
  return { cloudyBorderIntensity: drawn, custom: { ...custom, cloud: { file, drawn } satisfies CloudSize } };
}

export function isCloudToolId(id: string | null | undefined): id is CloudToolId {
  return !!id && CLOUD_TOOL_SPECS.some((spec) => spec.id === id);
}

/** True for a rectangle, ellipse or polygon whose border is scalloped, whichever program drew it. */
export function isCloudAnnotation(annotation: { type: PdfAnnotationSubtype; cloudyBorderIntensity?: number }): boolean {
  return (
    CLOUD_TOOL_SPECS.some((spec) => spec.subtype === annotation.type) && (annotation.cloudyBorderIntensity ?? 0) > 0
  );
}

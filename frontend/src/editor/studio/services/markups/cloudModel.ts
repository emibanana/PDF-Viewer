import { PdfAnnotationSubtype } from "@embedpdf/models";

export type CloudToolId = "cloudRectangle" | "cloudEllipse" | "cloudPolygon" | "cloudPlus";

export interface CloudToolSpec {
  id: CloudToolId;
  /** Cloud+: the cloud is followed by a callout text box whose leader points at it. */
  callout?: boolean;
  /** The plugin tool this one is built on, which supplies the drawing handler and editing behaviour. */
  baseToolId: "square" | "circle" | "polygon";
  subtype: PdfAnnotationSubtype.SQUARE | PdfAnnotationSubtype.CIRCLE | PdfAnnotationSubtype.POLYGON;
  /** `/Subj` of a new cloud; the Markups List groups by it. */
  subject: string;
}

export const CLOUD_TOOL_SPECS: readonly CloudToolSpec[] = [
  { id: "cloudRectangle", baseToolId: "square", subtype: PdfAnnotationSubtype.SQUARE, subject: "Cloud" },
  { id: "cloudEllipse", baseToolId: "circle", subtype: PdfAnnotationSubtype.CIRCLE, subject: "Cloud" },
  { id: "cloudPolygon", baseToolId: "polygon", subtype: PdfAnnotationSubtype.POLYGON, subject: "Cloud" },
  { id: "cloudPlus", callout: true, baseToolId: "square", subtype: PdfAnnotationSubtype.SQUARE, subject: "Cloud" },
];

export interface CalloutRect {
  origin: { x: number; y: number };
  size: { width: number; height: number };
}

interface Point {
  x: number;
  y: number;
}

const CALLOUT_SIZE = { width: 150, height: 44 };
const CALLOUT_GAP = 48;
/** Room around the leader for its stroke and arrowhead inside the annotation's rect. */
const LEADER_PAD = 8;

/**
 * Where Cloud+'s text box goes and the leader that joins it to the cloud, in page points with y
 * down, in the shape the plugin's callout annotation expects: `rect` covers the box and leader,
 * `rectangleDifferences` insets it back to the box, and the leader is `[tip, knee, box edge]`.
 * The box sits level with the cloud's middle to its right, else to its left, else (a cloud that
 * spans the page) below it.
 */
export function calloutGeometry(cloud: CalloutRect, pageWidth: number | null) {
  const { width, height } = CALLOUT_SIZE;
  const midX = cloud.origin.x + cloud.size.width / 2;
  const midY = cloud.origin.y + cloud.size.height / 2;
  const right = cloud.origin.x + cloud.size.width;
  const bottom = cloud.origin.y + cloud.size.height;
  const needed = CALLOUT_GAP + width;
  let box: Point;
  let tip: Point;
  let edge: Point;
  if (pageWidth === null || right + needed <= pageWidth) {
    box = { x: right + CALLOUT_GAP, y: midY - height / 2 };
    tip = { x: right, y: midY };
    edge = { x: box.x, y: midY };
  } else if (cloud.origin.x - needed >= 0) {
    box = { x: cloud.origin.x - needed, y: midY - height / 2 };
    tip = { x: cloud.origin.x, y: midY };
    edge = { x: box.x + width, y: midY };
  } else {
    box = { x: Math.min(Math.max(0, midX - width / 2), Math.max(0, pageWidth - width)), y: bottom + CALLOUT_GAP };
    tip = { x: midX, y: bottom };
    edge = { x: box.x + width / 2, y: box.y };
  }
  const knee = { x: (tip.x + edge.x) / 2, y: (tip.y + edge.y) / 2 };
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

export function isCloudToolId(id: string | null | undefined): id is CloudToolId {
  return !!id && CLOUD_TOOL_SPECS.some((spec) => spec.id === id);
}

/** True for a rectangle, ellipse or polygon whose border is scalloped, whichever program drew it. */
export function isCloudAnnotation(annotation: { type: PdfAnnotationSubtype; cloudyBorderIntensity?: number }): boolean {
  return (
    CLOUD_TOOL_SPECS.some((spec) => spec.subtype === annotation.type) && (annotation.cloudyBorderIntensity ?? 0) > 0
  );
}

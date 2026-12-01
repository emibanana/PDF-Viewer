import { PdfAnnotationSubtype } from "@embedpdf/models";

export type CloudToolId = "cloudRectangle" | "cloudEllipse" | "cloudPolygon";

export interface CloudToolSpec {
  id: CloudToolId;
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
];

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

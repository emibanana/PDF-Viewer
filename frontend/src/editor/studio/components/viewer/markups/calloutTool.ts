import type { AnnotationCapability, AnnotationTool } from "@embedpdf/plugin-annotation";
import { PdfAnnotationSubtype, type PdfAnnotationObject } from "@embedpdf/models";

type ToolRegistry = Pick<AnnotationCapability, "getTool" | "addTool">;

export const CALLOUT_APPEARANCE_TOOL_ID = "calloutAppearance";

const MATCH_FOREIGN_CALLOUT = 30;

/**
 * A callout whose `/Rect` also spans its leader line and has no `/RD` (Bluebeam writes them so):
 * the vector renderer can only fill that whole rectangle, while the file's appearance stream
 * knows where the text box really is. Our own callouts always carry `/RD`.
 */
export function isFlatCallout(annotation: PdfAnnotationObject): boolean {
  if (annotation.type !== PdfAnnotationSubtype.FREETEXT) return false;
  const { calloutLine, rectangleDifferences: rd } = annotation;
  if (!calloutLine || calloutLine.length < 2) return false;
  return !rd || (rd.left === 0 && rd.top === 0 && rd.right === 0 && rd.bottom === 0);
}

/**
 * Claims the flat callouts of other programs and draws them from their appearance stream, which
 * is the only faithful source for their box, fill and text. Every other markup keeps drawing as
 * a vector. Safe to call again.
 */
export function registerCalloutAppearanceTool(api: ToolRegistry): void {
  if (api.getTool(CALLOUT_APPEARANCE_TOOL_ID)) return;
  const base = api.getTool("text");
  if (!base) return;
  const tool: AnnotationTool = {
    ...base,
    id: CALLOUT_APPEARANCE_TOOL_ID,
    name: "Callout",
    labelKey: undefined,
    matchScore: (annotation: PdfAnnotationObject) => (isFlatCallout(annotation) ? MATCH_FOREIGN_CALLOUT : 0),
    behavior: { ...base.behavior, useAppearanceStream: true },
  };
  api.addTool(tool);
}

import type { AnnotationCapability, AnnotationTool } from "@embedpdf/plugin-annotation";
import { PdfAnnotationBorderStyle, type PdfAnnotationObject } from "@embedpdf/models";
import {
  CLOUD_TOOL_SPECS,
  DEFAULT_CLOUD_INTENSITY,
  isCloudAnnotation,
  type CloudToolSpec,
} from "@editor/services/markups/cloudModel";

type ToolRegistry = Pick<AnnotationCapability, "getTool" | "addTool">;

const CLOUD_STROKE = "#e53935";
const MATCH_CLOUD = 12;

function buildTool(spec: CloudToolSpec, base: AnnotationTool): AnnotationTool {
  return {
    ...base,
    id: spec.id,
    name: spec.subject,
    labelKey: undefined,
    matchScore: (annotation: PdfAnnotationObject) =>
      isCloudAnnotation(annotation as Parameters<typeof isCloudAnnotation>[0]) && annotation.type === spec.subtype
        ? MATCH_CLOUD
        : 0,
    defaults: {
      type: spec.subtype,
      subject: spec.subject,
      color: "transparent",
      strokeColor: CLOUD_STROKE,
      opacity: 1,
      strokeWidth: 2,
      strokeStyle: PdfAnnotationBorderStyle.SOLID,
      cloudyBorderIntensity: DEFAULT_CLOUD_INTENSITY,
    },
    interaction: { ...base.interaction, cursor: "crosshair" },
    behavior: { deactivateToolAfterCreate: false, selectAfterCreate: true },
    clickBehavior: undefined,
  };
}

/**
 * Adds the cloud tools, each built on the plugin's square, circle or polygon tool so drawing,
 * selection, resizing and undo behave the same; the plugin and the PDF engine already draw and
 * save a scalloped border when `cloudyBorderIntensity` is set. Safe to call again: tools that
 * exist are left as they are.
 */
export function registerCloudTools(api: ToolRegistry): void {
  for (const spec of CLOUD_TOOL_SPECS) {
    if (api.getTool(spec.id)) continue;
    const base = api.getTool(spec.baseToolId);
    if (!base?.pointerHandler) continue;
    api.addTool(buildTool(spec, base));
  }
}

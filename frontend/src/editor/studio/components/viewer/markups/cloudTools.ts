import type { AnnotationCapability, AnnotationTool, HandlerFactory } from "@embedpdf/plugin-annotation";
import {
  PdfAnnotationBorderStyle,
  PdfAnnotationLineEnding,
  PdfAnnotationSubtype,
  PdfStandardFont,
  PdfTextAlignment,
  PdfVerticalAlignment,
  uuidV4,
  type PdfAnnotationObject,
} from "@embedpdf/models";
import { addAnnotation } from "@editor/services/markups/markupController";
import {
  CLOUD_TOOL_SPECS,
  calloutGeometry,
  DEFAULT_CLOUD_INTENSITY,
  isCloudAnnotation,
  type CloudToolSpec,
} from "@editor/services/markups/cloudModel";

type ToolRegistry = Pick<AnnotationCapability, "getTool" | "addTool">;

const CLOUD_STROKE = "#e53935";
const MATCH_CLOUD = 12;

type Handler = HandlerFactory<PdfAnnotationObject, string>;

/** Follows each committed cloud with a callout text box whose leader points into it. */
function calloutHandler(base: Handler): Handler {
  return {
    annotationType: base.annotationType,
    create(context) {
      return base.create({
        ...context,
        onCommit: (annotation, ctx) => {
          context.onCommit(annotation, ctx);
          if (annotation.type !== PdfAnnotationSubtype.SQUARE) return;
          const { rect, rectangleDifferences, calloutLine } = calloutGeometry(annotation.rect, context.pageSize?.width ?? null);
          addAnnotation(context.pageIndex, {
            type: PdfAnnotationSubtype.FREETEXT,
            intent: "FreeTextCallout",
            id: uuidV4(),
            pageIndex: context.pageIndex,
            created: new Date(),
            subject: "Cloud+",
            contents: "",
            rect,
            rectangleDifferences,
            calloutLine,
            lineEnding: PdfAnnotationLineEnding.OpenArrow,
            fontFamily: PdfStandardFont.Helvetica,
            fontSize: 12,
            fontColor: CLOUD_STROKE,
            strokeColor: CLOUD_STROKE,
            strokeWidth: 1,
            color: "#fffef7",
            opacity: 1,
            textAlign: PdfTextAlignment.Left,
            verticalAlign: PdfVerticalAlignment.Top,
          });
        },
      });
    },
  };
}

function buildTool(spec: CloudToolSpec, base: AnnotationTool): AnnotationTool {
  return {
    ...base,
    id: spec.id,
    name: spec.subject,
    labelKey: undefined,
    // Cloud+ matches nothing: an existing cloud belongs to the plain rectangle tool, so the two never tie.
    matchScore: (annotation: PdfAnnotationObject) =>
      !spec.callout &&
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
    pointerHandler: spec.callout ? calloutHandler(base.pointerHandler as Handler) : base.pointerHandler,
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
